"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";

type Status = "idle" | "starting" | "waiting" | "connecting" | "connected" | "sending" | "receiving" | "done" | "error";
type SignalMessage = { type: string; [key: string]: unknown };
const SIGNAL_URL = process.env.NEXT_PUBLIC_SIGNALING_URL || (typeof window !== "undefined" ? `ws://${window.location.hostname}:4001` : "ws://localhost:4001");
const CHUNK_SIZE = 16 * 1024;
const MAX_FILE_SIZE = 500 * 1024 * 1024;

export default function Home() {
  const [mode, setMode] = useState<"receiver" | "sender">("receiver");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("Ready when you are.");
  const [pairUrl, setPairUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [receivedName, setReceivedName] = useState("");
  const [receivedUrl, setReceivedUrl] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [token, setToken] = useState("");
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const chunksRef = useRef<ArrayBuffer[]>([]);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const expectedBytesRef = useRef(0);
  const receivedBytesRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aliveRef = useRef(true);

  const resetPeer = useCallback(() => {
    channelRef.current?.close();
    pcRef.current?.close();
    channelRef.current = null;
    pcRef.current = null;
    chunksRef.current = [];
    pendingCandidatesRef.current = [];
    expectedBytesRef.current = 0;
    receivedBytesRef.current = 0;
  }, []);

  const connectSocket = useCallback((onOpen: (socket: WebSocket) => void) => {
    setStatus("starting");
    setMessage("Connecting to Shortule…");
    const socket = new WebSocket(SIGNAL_URL);
    wsRef.current = socket;
    socket.onopen = () => onOpen(socket);
    socket.onerror = () => { if (aliveRef.current) { setStatus("error"); setMessage("Could not reach the pairing service. Check the server and try again."); } };
    socket.onclose = () => {
      if (aliveRef.current && !["done", "idle"].includes(status)) {
        setStatus((current) => current === "done" ? current : "error");
        setMessage((current) => current === "Transfer complete." ? current : "Connection closed. Refresh to start a new session.");
      }
    };
    socket.onmessage = async (event) => {
      let data: SignalMessage;
      try { data = JSON.parse(String(event.data)); } catch { return; }
      if (data.type === "created") {
        const id = String(data.roomId);
        const secret = String(data.token);
        setRoomCode(id);
        setToken(secret);
        const url = new URL(window.location.href);
        url.search = new URLSearchParams({ join: id, token: secret }).toString();
        setPairUrl(url.toString());
        setStatus("waiting");
        setMessage("Scan this code with your Android phone.");
      } else if (data.type === "joined") {
        setStatus("connecting");
        setMessage("Phone connected. Setting up a secure link…");
      } else if (data.type === "peer-joined") {
        setStatus("connecting");
        setMessage("Phone found. Setting up a secure link…");
      } else if (data.type === "signal") {
        await handleSignal(data.data as RTCSessionDescriptionInit | RTCIceCandidateInit | { candidate: null });
      } else if (data.type === "peer-left" || data.type === "room-closed") {
        resetPeer();
        setStatus("error");
        setMessage("The other device disconnected. Start a fresh session.");
      } else if (data.type === "error") {
        setStatus("error");
        setMessage(String(data.message || "Something went wrong."));
      }
    };
    return socket;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, resetPeer]);

  const sendSignal = useCallback((data: RTCSessionDescriptionInit | RTCIceCandidateInit) => {
    const socket = wsRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "signal", data }));
  }, []);

  const handleSignal = useCallback(async (signal: RTCSessionDescriptionInit | RTCIceCandidateInit | { candidate: null }) => {
    const pc = pcRef.current;
    if (!pc) return;
    try {
      if ("type" in signal && (signal.type === "offer" || signal.type === "answer")) {
        await pc.setRemoteDescription(signal as RTCSessionDescriptionInit);
        for (const candidate of pendingCandidatesRef.current) await pc.addIceCandidate(candidate);
        pendingCandidatesRef.current = [];
        if (signal.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal(answer);
        }
      } else if ("candidate" in signal && signal.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(signal as RTCIceCandidateInit);
        else pendingCandidatesRef.current.push(signal as RTCIceCandidateInit);
      }
    } catch {
      setStatus("error");
      setMessage("Could not establish the device connection. Please try again.");
    }
  }, [sendSignal]);

  const setupPeer = useCallback((role: "receiver" | "sender") => {
    resetPeer();
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    pcRef.current = pc;
    pc.onicecandidate = (event) => { if (event.candidate) sendSignal(event.candidate.toJSON()); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        setStatus("connected");
        setMessage(role === "receiver" ? "Connected. Waiting for a PDF…" : "Connected. Choose your PDF.");
      }
      if (["failed", "disconnected"].includes(pc.connectionState)) {
        setStatus("error");
        setMessage("The device connection was interrupted. Try pairing again.");
      }
    };
    if (role === "sender") {
      const channel = pc.createDataChannel("shortule-file", { ordered: true });
      configureChannel(channel, role);
      channelRef.current = channel;
      void pc.createOffer().then(async (offer) => {
        await pc.setLocalDescription(offer);
        sendSignal(offer);
      }).catch(() => { setStatus("error"); setMessage("Could not start the secure connection."); });
    } else {
      pc.ondatachannel = (event) => {
        channelRef.current = event.channel;
        configureChannel(event.channel, role);
      };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetPeer, sendSignal]);

  const configureChannel = (channel: RTCDataChannel, role: "receiver" | "sender") => {
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = 64 * 1024;
    channel.onopen = () => {
      setStatus("connected");
      setMessage(role === "receiver" ? "Connected. Waiting for a PDF…" : "Connected. Choose your PDF.");
    };
    channel.onmessage = (event) => {
      if (typeof event.data === "string") {
        let packet: { type?: string; name?: string; size?: number; mime?: string };
        try { packet = JSON.parse(event.data); } catch { return; }
        if (packet.type === "file-meta") {
          const incomingSize = Number(packet.size);
          const incomingName = typeof packet.name === "string" ? packet.name.slice(0, 180) : "document.pdf";
          if (!Number.isSafeInteger(incomingSize) || incomingSize <= 0 || incomingSize > MAX_FILE_SIZE || !incomingName.toLowerCase().endsWith(".pdf")) {
            setStatus("error");
            setMessage("The sender offered an invalid PDF or a file larger than the 500 MB limit.");
            channel.close();
            return;
          }
          chunksRef.current = [];
          receivedBytesRef.current = 0;
          expectedBytesRef.current = incomingSize;
          setReceivedName(incomingName);
          setProgress(0);
          setStatus("receiving");
          setMessage("Receiving your PDF…");
        } else if (packet.type === "file-received") {
          setProgress(100);
          setStatus("done");
          setMessage("Your computer confirmed the PDF was received.");
        } else if (packet.type === "file-end") {
          if (receivedBytesRef.current !== expectedBytesRef.current) {
            setStatus("error");
            setMessage("The received file is incomplete. Please send it again.");
            chunksRef.current = [];
            return;
          }
          const blob = new Blob(chunksRef.current, { type: "application/pdf" });
          const url = URL.createObjectURL(blob);
          setReceivedUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
          setProgress(100);
          setStatus("done");
          setMessage("Transfer complete.");
          channel.send(JSON.stringify({ type: "file-received" }));
        }
      } else if (event.data instanceof ArrayBuffer) {
        if (!expectedBytesRef.current || receivedBytesRef.current + event.data.byteLength > expectedBytesRef.current) {
          setStatus("error");
          setMessage("Unexpected or excessive file data received. The transfer was stopped.");
          chunksRef.current = [];
          channel.close();
          return;
        }
        chunksRef.current.push(event.data);
        receivedBytesRef.current += event.data.byteLength;
        setProgress(Math.min(100, Math.round(receivedBytesRef.current / expectedBytesRef.current * 100)));
      }
    };
    channel.onerror = () => { setStatus("error"); setMessage("The transfer channel encountered an error."); };
  };

  const startReceiver = useCallback(() => {
    setPairUrl("");
    setReceivedUrl("");
    setProgress(0);
    resetPeer();
    const socket = connectSocket((openSocket) => openSocket.send(JSON.stringify({ type: "create" })));
    socket.onmessage = async (event) => {
      let data: SignalMessage;
      try { data = JSON.parse(String(event.data)); } catch { return; }
      if (data.type === "created") {
        const id = String(data.roomId);
        const secret = String(data.token);
        setupPeer("receiver");
        setRoomCode(id); setToken(secret);
        const url = new URL(window.location.href);
        url.search = new URLSearchParams({ join: id, token: secret }).toString();
        setPairUrl(url.toString());
        setStatus("waiting"); setMessage("Scan this code with your Android phone.");
      } else if (data.type === "peer-joined") {
        setStatus("connecting"); setMessage("Phone found. Setting up a secure link…");
      } else if (data.type === "signal") await handleSignal(data.data as RTCSessionDescriptionInit | RTCIceCandidateInit);
      else if (data.type === "error") { setStatus("error"); setMessage(String(data.message)); }
      else if (data.type === "peer-left" || data.type === "room-closed") { resetPeer(); setStatus("error"); setMessage("The phone disconnected. Start a fresh session."); }
    };
  }, [connectSocket, handleSignal, resetPeer, setupPeer]);

  const startSender = useCallback((id: string, secret: string) => {
    setMode("sender");
    setRoomCode(id); setToken(secret);
    setProgress(0);
    const socket = connectSocket((openSocket) => openSocket.send(JSON.stringify({ type: "join", roomId: id, token: secret })));
    socket.onmessage = async (event) => {
      let data: SignalMessage;
      try { data = JSON.parse(String(event.data)); } catch { return; }
      if (data.type === "joined") {
        setStatus("connecting"); setMessage("Connected to the computer. Securing the link…");
        setupPeer("sender");
      } else if (data.type === "signal") await handleSignal(data.data as RTCSessionDescriptionInit | RTCIceCandidateInit);
      else if (data.type === "error") { setStatus("error"); setMessage(String(data.message)); }
      else if (data.type === "peer-left" || data.type === "room-closed") { resetPeer(); setStatus("error"); setMessage("The computer disconnected. Scan a new QR code."); }
    };
  }, [connectSocket, handleSignal, resetPeer, setupPeer]);

  const sendFile = async () => {
    const channel = channelRef.current;
    if (!file || !channel || channel.readyState !== "open") return;
    if (file.size > MAX_FILE_SIZE) { setMessage("This first version supports files up to 500 MB."); return; }
    setStatus("sending");
    setMessage("Sending your PDF…");
    setProgress(0);
    channel.send(JSON.stringify({ type: "file-meta", name: file.name, size: file.size, mime: "application/pdf" }));
    let offset = 0;
    while (offset < file.size) {
      if (channel.readyState !== "open") throw new Error("Connection lost");
      if (channel.bufferedAmount > 1024 * 1024) {
        await new Promise<void>((resolve) => {
          const check = () => channel.bufferedAmount <= 256 * 1024 || channel.readyState !== "open" ? resolve() : setTimeout(check, 40);
          check();
        });
      }
      const chunk = await file.slice(offset, offset + CHUNK_SIZE).arrayBuffer();
      channel.send(chunk);
      offset += chunk.byteLength;
      setProgress(Math.round(offset / file.size * 100));
    }
    channel.send(JSON.stringify({ type: "file-end" }));
    setStatus("sending");
    setMessage("Waiting for the computer to confirm the PDF…");
  };

  useEffect(() => {
    aliveRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const join = params.get("join");
    const secret = params.get("token");
    if (join && secret) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.search = "";
      window.history.replaceState({}, "", cleanUrl);
      startSender(join, secret);
    } else startReceiver();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => {
      aliveRef.current = false;
      try { wsRef.current?.send(JSON.stringify({ type: "leave" })); wsRef.current?.close(); } catch {}
      resetPeer();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => { if (receivedUrl) URL.revokeObjectURL(receivedUrl); }, [receivedUrl]);

  const chooseFile = (selected: File | undefined) => {
    if (!selected) return;
    if (selected.type !== "application/pdf" && !selected.name.toLowerCase().endsWith(".pdf")) {
      setMessage("Shortule currently accepts PDF documents only."); return;
    }
    if (selected.size > MAX_FILE_SIZE) { setMessage("This first version supports files up to 500 MB."); return; }
    setFile(selected);
    setMessage(`${selected.name} is ready to send.`);
  };

  const restart = () => {
    try { wsRef.current?.send(JSON.stringify({ type: "leave" })); wsRef.current?.close(); } catch {}
    resetPeer();
    setStatus("idle"); setMessage("Starting a fresh connection…"); setFile(null);
    setReceivedUrl(""); setPairUrl(""); setProgress(0);
    const url = new URL(window.location.href); url.search = ""; window.history.replaceState({}, "", url);
    setMode("receiver");
    setTimeout(startReceiver, 0);
  };

  const isSender = mode === "sender";
  const isBusy = ["starting", "connecting", "sending", "receiving"].includes(status);

  return (
    <main className="shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Shortule home"><span className="brand-symbol">↗</span> shortule</a>
        <span className="top-note"><i /> No accounts. No cloud drive.</span>
      </header>

      <section className="hero">
        <div className="eyebrow"><span className="eyebrow-line" /> PRIVATE FILE TRANSFER</div>
        <h1>Files move.<br /><span>Life keeps going.</span></h1>
        <p className="intro">Send a PDF from your phone to your computer in a few seconds. No cables, no sign-up, no drama.</p>
      </section>

      <section className="transfer-card">
        <div className="card-head">
          <div><span className="step-label">{isSender ? "YOUR PHONE" : "YOUR COMPUTER"}</span><h2>{isSender ? "Send a document" : "Receive a document"}</h2></div>
          <span className={`status-pill ${status}`}><i />{status === "waiting" ? "Waiting" : status === "connected" ? "Connected" : status === "sending" || status === "receiving" ? "Transferring" : status === "done" ? "Complete" : status === "error" ? "Needs attention" : isBusy ? "Working" : "Ready"}</span>
        </div>

        {!isSender ? (
          <div className="receiver-layout">
            <div className="qr-panel">
              {pairUrl ? <QRCodeSVG value={pairUrl} size={208} bgColor="#ffffff" fgColor="#111827" level="H" includeMargin /> : <div className="qr-placeholder"><span className="spinner" /><span>Preparing your code…</span></div>}
              <span className="qr-caption">SCAN TO CONNECT</span>
            </div>
            <div className="instructions">
              <div className="instruction"><span>01</span><p>Open your camera on Android.</p></div>
              <div className="instruction"><span>02</span><p>Scan the QR code and open the link.</p></div>
              <div className="instruction"><span>03</span><p>Choose a PDF and send it here.</p></div>
              <div className="connection-note"><span className="lock">⌑</span><p>Your file travels directly between devices when the network allows it. Shortule does not store your documents.</p></div>
            </div>
          </div>
        ) : (
          <div className="sender-panel">
            <div className="phone-ready"><span className="phone-icon">↑</span><div><strong>Computer found</strong><p>Your devices are pairing. Keep this tab open.</p></div></div>
            <input ref={fileInputRef} className="hidden-input" type="file" accept="application/pdf,.pdf" onChange={(event) => chooseFile(event.target.files?.[0])} />
            <button className="file-button" onClick={() => fileInputRef.current?.click()} disabled={status !== "connected" && status !== "done"}><span>＋</span> Choose PDF</button>
            {file && <div className="selected-file"><span className="pdf-icon">PDF</span><div><strong>{file.name}</strong><small>{(file.size / (1024 * 1024)).toFixed(2)} MB</small></div><button className="remove-file" onClick={() => setFile(null)} aria-label="Remove file">×</button></div>}
            <button className="send-button" onClick={() => void sendFile()} disabled={!file || status !== "connected"}>Send document <span>↗</span></button>
          </div>
        )}

        <div className="progress-area">
          <div className="progress-copy"><span>{message}</span>{["sending", "receiving", "done"].includes(status) && <strong>{progress}%</strong>}</div>
          {["sending", "receiving", "done"].includes(status) && <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>}
          {receivedUrl && <a className="download-link" href={receivedUrl} download={receivedName}>↓ Download {receivedName}</a>}
          {status === "error" && <button className="retry-button" onClick={restart}>Start a new connection ↗</button>}
        </div>
      </section>

      <footer className="footer">
        <span>SHORTULE <b>·</b> SCAN. CONNECT. SEND.</span>
        <span>Open source, built for simple things.</span>
      </footer>
    </main>
  );
}
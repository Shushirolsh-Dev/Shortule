# Shortule

**Scan. Connect. Send.**

Shortule is an open-source, browser-based file transfer project. The first release is focused on sending PDF documents from an Android phone to a Windows computer without accounts or cloud file storage.

## Current implementation

- Windows browser creates a short-lived pairing room and displays a QR code.
- Android scans the QR code with its camera and opens the sender page.
- A small WebSocket service exchanges WebRTC connection details only.
- WebRTC DataChannel sends PDF chunks directly between the two browsers where the network permits it.
- The receiver validates the announced size, assembles the PDF and provides a download link.\n- The receiver acknowledges completion so the sender knows the computer received the full announced file.
- No account, permanent file library, or Shortule upload endpoint is used.

**Important:** this is an early development build. Browser and network conditions vary. A direct peer-to-peer connection is not guaranteed; TURN support must be configured for restrictive networks. Do not use an unreviewed development build for sensitive documents.

## Requirements

- Node.js 20.9 or later
- npm
- A modern Android browser and a modern Windows browser
- HTTPS in production (required for installability and secure browser capabilities)

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open the web app at [http://localhost:3000](http://localhost:3000). The signalling server listens on port 4001.

### Test with a real Android phone

1. Put the Windows computer and Android phone on the same Wi-Fi network.
2. Find the computer's LAN IP address.
3. On the Windows computer, open the app using its LAN address, for example `http://192.168.1.20:3000`.
4. Set `NEXT_PUBLIC_SIGNALING_URL=ws://192.168.1.20:4001` in `.env.local`, then restart the app.
5. Allow inbound TCP connections to ports 3000 and 4001 in the Windows firewall.
6. Scan the QR code with the Android camera.

For production, deploy the web app and signalling service behind HTTPS/WSS. Do not expose the development server directly to the public internet.

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `NEXT_PUBLIC_SIGNALING_URL` | Browser WebSocket endpoint | `ws://localhost:4001` |
| `SIGNALING_PORT` | Signalling server port | `4001` |\n| `SIGNALING_HOST` | Signalling bind address | `0.0.0.0` |\n| `MAX_ROOMS` | Maximum active pairing rooms | `500` |\n| `ALLOWED_ORIGINS` | Optional comma-separated origin allowlist | empty (development) |

The public signalling URL is not a secret. The room token inside each QR code is a temporary session credential. The sender removes the pairing query from its address bar after reading it. The signalling service applies message-size limits, basic per-IP message rate limiting, room caps, token comparison, and idle-socket heartbeats. These are baseline protections, not a substitute for a production security review.

## Current limits

- PDF files only
- 500 MB client-side size limit
- One sender per receiver session
- Pairing rooms expire after five minutes
- The receiver currently assembles the received file in browser memory before download
- STUN is configured; TURN relay is not yet configured
- Keep both browser tabs open during transfer

## App icon\n\n`public/icon.svg` is a temporary SVG placeholder so the PWA manifest has an icon reference. Replace it with the final Shortule brand artwork when ready.\n\n## Security notes

The signalling server relays WebRTC negotiation messages; it does not receive file chunks. WebRTC encrypts DataChannel traffic in transit. This does not replace a security review. Before production use, add TURN configuration, stronger operational rate limits, deployment monitoring, and cross-browser testing.

## Development

```bash
npm run dev
npm run build
npm start
```

Contributions and reproducible bug reports are welcome.

---

**Shortule — Scan. Connect. Send.**

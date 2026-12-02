# Shortule

**Scan. Connect. Send.**

Shortule is an open-source, browser-based file transfer project designed to make sending files from an Android phone to a Windows computer feel simple.

The goal is straightforward: open Shortule on your computer, scan a QR code with your phone, choose a file, and send it — without creating an account.

> **Project status:** Early development. The repository is being set up, and the transfer experience is still being built. Features described below are the intended direction, not a claim that they are already available.

## The idea

Moving a document from a phone to a computer should not require cables, account creation, or a complicated setup.

Shortule is being designed around a focused first experience:

1. Open Shortule in a browser on your Windows computer.
2. A temporary connection QR code is displayed.
3. Scan the QR code with your Android phone.
4. Select a document on your phone.
5. Send it to your computer.

The initial focus is **Android-to-Windows PDF transfer**. The underlying transfer design should be flexible enough to support more file types and platforms over time.

## Product principles

- **No accounts:** connecting and transferring should not require registration.
- **No unnecessary complexity:** the core experience should stay quick and easy to understand.
- **Privacy-minded by design:** prefer direct device-to-device transfer where browser and network conditions allow it.
- **Temporary connections:** pairing sessions should use short-lived credentials and expire.
- **Honest progress:** show clear connection, transfer, completion, and error states.
- **Open development:** build in public and welcome useful contributions.

## How it is intended to work

Shortule is planned around WebRTC:

- A small signalling service helps the two browsers discover each other and exchange connection details.
- A WebRTC DataChannel carries file data directly between devices when a direct connection is possible.
- A TURN relay may be needed when a network prevents a direct peer-to-peer connection.

The signalling service is not intended to act as permanent file storage. Actual connection paths depend on browser support, network configuration, and relay availability; direct transfer cannot be guaranteed on every network.

## Planned technology

The current implementation direction is:

- **Frontend:** Next.js, React, TypeScript, and Tailwind CSS
- **Connectivity:** WebRTC DataChannels
- **Pairing and signalling:** WebSocket-based signalling service
- **Installability:** Progressive Web App (PWA) support

These choices may evolve as development and testing reveal better options.

## Development priorities

- [ ] Build the Windows receiver experience
- [ ] Generate a temporary QR pairing session
- [ ] Build the Android sender experience
- [ ] Establish a secure peer connection
- [ ] Transfer PDF files with progress feedback
- [ ] Handle disconnects, expired sessions, and failed transfers
- [ ] Test across supported Android and Windows browsers
- [ ] Improve large-file handling and browser compatibility
- [ ] Evaluate TURN relay support for restrictive networks
- [ ] Expand file-type support

## Security and privacy

Shortule is intended to transfer files between devices without requiring users to upload them to a permanent Shortule cloud library.

Before real-world use, the implementation must be reviewed and tested for secure pairing, unpredictable session credentials, session expiry, transport security, input validation, and safe handling of received files.

Do not use an unfinished development build to transfer sensitive documents.

## Contributing

Shortule is being developed in the open. Contributions, bug reports, testing feedback, and thoughtful feature suggestions are welcome.

When opening an issue, include:

- What you expected to happen
- What actually happened
- Your browser and operating system
- Steps to reproduce the issue
- Relevant error messages, with private information removed

For code contributions, keep changes focused and explain the problem they solve.

## Project direction

Shortule is intentionally starting with one clear job: **make sending a document from Android to Windows easy.**

The priority is to make that experience dependable before expanding the product.

---

**Shortule — Scan. Connect. Send.**

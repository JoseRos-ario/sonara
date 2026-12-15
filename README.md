# SONARA
<!-- SONARA logo by Paul Camerlo -->
<img width="200" height="246" alt="sonera5" src="https://github.com/user-attachments/assets/5cc59beb-6369-43f4-a4f8-f60ae478e238" />


> Modern desktop-grade music player & audio studio with a 10-band EQ, real-time frequency visualizers, Spotify integration, and customizable themes. *FULLY VIBE-CODED*

SONARA is a full-stack music workstation built with React, TypeScript, Vite, and Express (running on Bun). It combines a customizable studio UI with a Web Audio API processing engine, real-time FFT visualizers, live synced lyrics, and Spotify OAuth PKCE / Web Playback SDK integration.

---

## Features

- **10-Band Parametric Equalizer (`sonaraAudioEngine`):** Real-time Web Audio API frequency shaping with macro controls and custom EQ profiles.
- **Real-Time Audio Visualizer:** 9 visualizer modes driven by live FFT spectrum analysis with lyric synesthesia effects.
- **Spotify Integration:** OAuth PKCE authentication, Spotify Connect device switching, in-browser Web Playback SDK streaming, and library/playlist syncing.
- **Synced Lyrics & Offset Calibration:** Time-synced lyric display with per-track timing offset adjustments.
- **Customizable Themes & Layouts:** Multiple player layouts, theme presets, and custom JSON theme support persisted locally and synced via Firebase.
- **Persistent Queue & Listening History:** Drag-and-drop queue reordering, shuffle/repeat modes, and session tracking.

---

## Tech Stack

- **Runtime & Package Manager:** [Bun](https://bun.sh/) (Node.js compatible)
- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Express (`server.ts`)
- **Audio & Streaming:** Web Audio API, Spotify Web Playback SDK & Web API
- **Auth & Cloud Sync:** Firebase

---

## Getting Started

### 1. Clone the Repository
```bash
git clone [https://github.com/JoseRos-ario/sonara.git](https://github.com/JoseRos-ario/sonara.git)

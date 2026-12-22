# ParallaxDesk

A face- and eye-gaze-tracked **off-axis 3D spatial desktop** built with **Electron**, **React**, **Three.js**, and **MediaPipe Tasks Vision** — works on **phones (Android/iOS PWA)** and **Windows desktop**.

It turns your physical display into a depth-calibrated window into an architectural 3D workspace: as you move your head left, right, up, down, or closer, both the WebGL recessed room and floating frosted-glass panels shift in 1:1 synchronized asymmetric frustum projection.

---

## Features

- **Synchronized Off-Axis Projection (`src/math/offAxisProjection.ts`)**
  - Three.js asymmetric frustum (`Matrix4.makePerspective`) locked to the physical screen plane at `z = 0`.
  - 1:1 matched CSS 3D `perspective` and `perspective-origin` so DOM text stays crisp while aligning with WebGL depth walls, wood slats, and rear-wall drop shadows.
  - Dynamically orients the physical diagonal across portrait phones (`6.1"`, `6.7"`) and landscape monitors (`14"`–`32"`).
- **Real-Time Face & Eye-Gaze Tracking (`src/tracking/`)**
  - Powered by `@mediapipe/tasks-vision` `FaceLandmarker` (478 3D landmarks, iris centers `468`/`473`, 52 ARKit blendshapes, and transformation matrices).
  - Local offline bundling (`npm run setup:mediapipe`) for Electron builds; automatically probes and loads from jsDelivr CDN (`@mediapipe/tasks-vision@1.5.0`) + Google Storage model URL on web / GitHub Pages builds without 404 console delays.
  - Casiez 1€ adaptive smoothing, blink suppression, 5-point affine eye-gaze calibration, and a zero-re-render 60 fps tracking bus.
  - Includes **Touch / Mouse Parallax** and **Demo Orbit** modes when no camera is active.
- **Phone / Mobile PWA Mode**
  - Automatically switches to a proportional handheld 3D diorama chamber on narrow viewports (`< 820 px`) with single-card focus, depth push/pull (`±0.8 cm`), and a dedicated **Pure 3D Chamber View** toggle in the bottom dock.
  - Includes `public/manifest.webmanifest`, `viewport-fit=cover`, safe-area padding, and iOS `playsinline` front-camera support — tap **Share → Add to Home Screen** (iOS) or **Install app** (Android) for fullscreen use.
- **Three Curated Architectural Themes**
  - **Atelier Obsidian** (default): matte charcoal plaster, walnut acoustic slats, warm overhead light cove, brushed brass accents.
  - **Nordic Studio**: warm limestone plaster, pale oak slats, daylight cove, terracotta accents.
  - **Observatory Dusk**: marine slate walls, horizontal architectural louvers, zenith cool light.
- **Interactive Spatial Widgets**
  - **Chrono** (editorial clock, Pomodoro focus timer, theme switcher), **Apps** (searchable Windows Start Menu/system launcher with dock pinning), **Notes** (multi-tab text & checklist persisted to `localStorage`), **Tracker** (privacy-first wireframe landmark preview, telemetry, reticle & dwell controls), **Calculator**, and **Ambient Soundscape** (offline Web Audio API soundscapes).
- **Windows Desktop Integration (`electron/`)**
  - Frameless fullscreen-capable window with dark background startup, system tray menu (**Start with Windows**), global hotkey **`Alt+Shift+3`** to recenter, real CPU/RAM stats, and privileged offline `app://` protocol.

---

## Using on Your Phone (iOS / Android)

Mobile browsers require **HTTPS** for front-camera access (`getUserMedia`). Open the deployed GitHub Pages URL:

```text
https://muhammedmusharaf007.github.io/parallax-desk/
```

1. Tap **Orbit** to see the 3D parallax immediately, or swipe the background in **Touch** mode.
2. Tap **Camera** and grant front-camera permission for live face & iris tracking.
3. Tap the **3D Room** icon (`EyeOff`) on the bottom dock to hide the floating card and inspect the pure 3D chamber.
4. Open **Calibrate** (top-right sliders icon) to choose **6.1" Phone** or **6.7" Phone** and run 5-point eye-gaze calibration.
5. Add to your Home Screen from Safari or Chrome to run fullscreen like a native app.

---

## Quick Start on Desktop (Windows / macOS / Linux)

```bash
npm install
npm run setup:mediapipe   # Downloads WASM & model for offline Electron builds
npm run dev               # Browser preview at http://localhost:5173
npm run electron:start    # Build & launch Electron desktop app
```

### Build a Windows `.exe` Installer

```bash
npm run dist:win
```

Outputs NSIS installer and portable executable to `release/`.

---

## Tests & Verification

```bash
npm test    # Off-axis projection, portrait phone optics, 1€ filter, head/eye pose tests
npm run build
```

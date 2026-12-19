# ✋ Air Canvas

**Real-time hand-tracking air drawing in the browser. No plugins. No installs. Pure CV magic.**

Turn your webcam into a touchless drawing tablet. MediaPipe Hands runs entirely in the browser, tracks your hand in real time, and maps gestures to drawing actions — draw in the air with your index finger, erase with a fist pinch, clear the canvas with an open palm.

Built with a **glassmorphic dark-mode HUD**, neon glow strokes, and smooth anti-aliased line rendering — no native app, no backend, no dependencies to install.

---

## ✨ Features

- 🖐️ **Real-time single-hand tracking** via MediaPipe Hands (WebAssembly, runs fully in-browser)
- ✏️ **Air drawing** with index finger — smooth lerp-interpolated neon strokes
- 🎨 **5 neon brush colours** — Cyan, Purple, Green, White, Red — switchable by gesture or click
- 🔲 **Pinch eraser** — closed-fist pinch gesture to erase
- 📏 **Gesture brush resize** — pinch + middle finger to dynamically resize brush
- 🖐️ **Open-palm clear** — hold open palm to wipe the canvas
- ↩️ **Undo / Redo** with full stroke history stack
- 💾 **Export to PNG** — downloads your artwork as a transparent PNG
- 📷 **Camera / Whiteboard modes** — toggle between live video background and solid canvas
- 🔬 **Alphabet scanner** — geometry-based A–Z stroke classifier with scan animation
- 🖱️ **Mouse & touch fallback** — draw with mouse or finger on touchscreen without camera
- ⌨️ **Keyboard shortcuts** — `Z` undo, `Y` redo, `C` clear, `S` save, `W` toggle whiteboard, `Space` scan
- 📊 **Live FPS & diagnostics HUD** — engine speed, brush size, active gesture display

---

## 🖐️ Gesture Reference

| Hand Gesture | Action |
|---|---|
| ☝️ Index finger up (alone) | **Draw** |
| ✌️ Index + Middle fingers up | **Select** colour from palette |
| 🤏 Fist pinch (thumb + index, finger DOWN) | **Erase** |
| 🤏 Fist pinch + Middle finger up | **Resize** brush (move hand apart/together) |
| 🖐️ Open palm held for ~0.8s | **Clear** entire canvas |

> **Beginner tip:** click the `?` button in the header for the in-app quick-start guide, gesture list, and keyboard shortcuts.

### Tips for smooth drawing

- Keep **one hand** in frame, about an arm's length from the camera, with your palm facing the lens and decent front lighting.
- To draw, extend **only your index finger** and move deliberately. Fingertip tracking is automatically smoothed, so natural hand shake won't wiggle the line.
- To finish a stroke, lower your hand or change gesture; wait a moment between gesture changes so the tracker can confirm the new pose.
- No webcam? You can draw directly on the canvas with a **mouse or touchscreen**, and use the bottom dock to change color and brush size.

---

## 🚀 Quick Start

No build step. No npm install. Just open in a browser.

### Option 1 — Local server (recommended)

```bash
cd web
python3 -m http.server 9000
# Open http://localhost:9000
```

### Option 2 — Any static host

Drop the `web/` folder onto GitHub Pages, Vercel, Netlify, or any static host — it works with zero configuration.

> **Camera permissions required.** The browser will prompt for webcam access when you click "Initialize Camera Feed". MediaPipe models are streamed from the jsDelivr CDN on first load (~8 MB, cached after that).

---

## 🗂️ Project Structure

```
air-canvas/
├── web/                        # ← Deploy this folder
│   ├── index.html              # App shell & HUD markup
│   ├── app.js                  # Core engine: tracking, gestures, drawing, recognition
│   └── style.css               # Glassmorphic design system
│
├── hand_tracking/
│   └── hand_tracker.py         # Python/OpenCV MediaPipe tracker (standalone)
├── gesture_engine/
│   └── gestures.py             # Python gesture state machine
├── drawing_engine/
│   └── canvas.py               # Python canvas layer manager
├── recognition/
│   ├── model.py                # CNN architecture (A–Z classifier)
│   └── preprocess.py           # Image preprocessing pipeline
├── ui/
│   └── hud.py                  # Python OpenCV HUD renderer
├── scripts/
│   └── train_emnist.py         # EMNIST CNN training script
├── models/                     # Trained model weights (gitignored)
├── exports/                    # Saved canvas exports
├── requirements.txt            # Python dependencies
└── README.md
```

---

## 🏗️ Architecture

### Web App (Browser)

```
MediaPipe Camera Util
        │ frame (30fps)
        ▼
  Hands.send(videoFrame)
        │ landmarks [21 points × {x,y,z}]
        ▼
  onHandTrackingResults()
   ├─ detectFingerStates()    → which fingers are extended?
   ├─ pinch distance calc     → thumb tip ↔ index tip distance
   ├─ Gesture state machine   → DRAW / ERASE / SELECT / RESIZE / CLEAR / IDLE
   └─ drawHandSkeleton()      → cursor ring on hands-overlay canvas
        │
        ▼
  handleDrawOrEraseStep()     → lerp-smoothed point → drawSegment()
        │
        ▼
  drawingCanvas (2D context)  → neon glow stroke (2-layer: soft outer + hard core)
```

### Gesture Priority (highest → lowest)

```
CLEAR (open palm hold)  →  DRAW (index up)  →  SELECT (index+middle)
  →  RESIZE (pinch+middle)  →  ERASE (fist pinch)  →  IDLE
```

> **Why DRAW before ERASE?** When pointing with the index finger, the thumb is naturally close to the hand — well within a loose pinch threshold. By checking DRAW first and requiring a *closed-fist* pinch (index finger curled) for ERASE, accidental erasure is eliminated.

---

## 🛠️ Python Backend (Optional)

The `web/` folder is fully self-contained. The Python modules in the root are an **optional standalone version** using OpenCV for rendering (useful for offline demos or Raspberry Pi deployments).

### Setup

```bash
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

> Requires Python 3.10 or 3.11 for best MediaPipe + TensorFlow compatibility.

### Train the Alphabet Recogniser

```bash
python scripts/train_emnist.py --epochs 12
# Quick smoke test:
python scripts/train_emnist.py --epochs 1 --limit-train 5000
```

After training, draw a single uppercase letter in the web app and press `Space` to classify it.

---

## 🎨 Design System

The UI is built with a custom CSS design system — no frameworks, no Tailwind.

| Token | Value |
|---|---|
| Background | `#0a0a0f` |
| Glass panels | `rgba(18,18,29,0.55)` + `backdrop-filter: blur(20px)` |
| Neon Cyan | `rgb(0, 240, 255)` |
| Neon Purple | `rgb(255, 85, 210)` |
| Neon Green | `rgb(125, 255, 90)` |
| Font (headings) | Space Grotesk |
| Font (body/UI) | Inter |

Strokes are rendered as **two canvas layers** — a wide soft glow pass at 18% opacity, then a sharp neon core with `shadowBlur` — giving the signature neon tube effect.

---

## 📋 Keyboard Shortcuts

| Key | Action |
|---|---|
| `Z` | Undo last stroke |
| `Y` | Redo stroke |
| `C` | Clear canvas |
| `S` | Export PNG |
| `W` | Toggle whiteboard / camera mode |
| `Space` | Run alphabet scan |

---

## 🗺️ Roadmap

- [ ] Multi-hand support (one hand draws, other controls tools)
- [ ] Radial gesture menu for brush style and opacity
- [ ] On-device user adaptation (personalise gesture thresholds after calibration)
- [ ] Word-level recognition using a sequence model
- [ ] Left/right hand toggle for stricter thumb detection
- [ ] Sound cues for gesture events
- [ ] Recording mode — export a timelapse of the canvas

---

## 🤝 Contributing

Contributions, issues and feature requests are welcome!

1. Fork the repo
2. Create your branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m 'feat: add your feature'`
4. Push: `git push origin feature/your-feature`
5. Open a Pull Request

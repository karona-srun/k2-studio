# K2 Studio FREE (Khmer Edition) — TypeScript / Next.js / Electron Rebuild

A complete rebuild of the original Vite + Electron + Python application using:
- **Next.js 14** (App Router, static export)
- **TypeScript** (strict mode)
- **Tailwind CSS 3**
- **Electron 31** (with Express backend on port 3001)
- **edge-tts** (via bundled Python) for Khmer neural voices
- **FFmpeg** (via fluent-ffmpeg) for rendering

## Features
- Load video + background music (BGM)
- Add a PNG/JPG logo at the top-left and a banner at the bottom (up to 10 MB each); preview, replace, or remove them under Media & Subtitles. Both are included in exported videos.
- Add draggable, resizable blur boxes to censor regions in the preview and exported video, and adjust the subtitle preview from 12–48 px.
- Transcribe & translate video to Khmer via **Google Gemini** (failover across multiple API keys)
- Long videos are converted locally to a compact mono speech track before upload, reducing transcription upload and processing time
- Edit subtitles in a spreadsheet-style table with inline Khmer text editing
- Ten voice profiles with distinct pitch/rate settings, including adults, grandparents, children, young adults, and narrators
- Generate TTS audio via Edge-TTS (bundled Python)
- Timeline editor with draggable blocks (T1 text, A1 audio, A2 BGM)
- Speed control & retiming
- Export / Import SRT
- Final render with FFmpeg (mix TTS tracks, BGM, optional original audio)
- Dark / Light theme with full colour customisation
- Settings persisted to `localStorage`
- Toast notifications

---

## Prerequisites
- **Node.js ≥ 20** (tested on v24.13)
- **Python 3.11+** (run `npm run setup:python` to install `edge-tts` in a project-local environment)
- **FFmpeg** + **FFprobe** on PATH (or place in `tools/ffmpeg.exe`, `tools/ffprobe.exe`)

The original distribution already includes `tools/` with:
```
tools/
├── ffmpeg.exe
├── ffprobe.exe
└── python/ (full embedded Python 3.13 + edge-tts)
```
This rebuild **reuses that folder automatically** (looks for `../tools` relative to the project).

---

## Quick Start (Development)

```bash
cd dai-dubber
npm install          # once
npm run setup:python # once: creates .venv and installs the TTS dependencies
npm run setup:separation # once: Python 3.11, installs Demucs and downloads its model
npm run dev          # starts Next.js on :3000 + Electron with hot reload
```

`npm run dev` runs:
- `next dev -p 3000` (renderer)
- `tsc -p electron/tsconfig.json` (compile main process)
- `wait-on tcp:3000 && DAI_DEV=http://localhost:3000 electron .` (Electron loads the dev server)

The backend API always runs on **http://localhost:3001** (Express inside Electron main).

Python resolution: `DAI_PYTHON_PATH` (if set), the project's `.venv`, bundled Python, then `python3` on macOS/Linux or `python` on Windows. Restart the app after setting up Python. For a custom interpreter, install `electron/python/requirements.txt` using that interpreter's `-m pip install -r` command.

Vocal removal uses a local Demucs model to create an instrumental video, then uses that same video for preview and export. It processes all main-track clips before enabling removal; inserted ads keep their own audio. Processing can take several minutes and some vocal residue may remain. The first setup needs internet for packages and model weights; processing runs locally afterward. Set `DAI_SEPARATION_BASE_PYTHON` to a Python 3.11 executable when running setup if needed. A separate environment (`.venv-separation`) avoids changing the TTS interpreter. For packaged apps, install `electron/python/requirements-separation.txt` with a compatible interpreter and set `DAI_SEPARATION_PYTHON_PATH` to it.

---

## Production Build

```bash
npm run build        # next build + electron tsc
npm start            # run packaged-style (serves out/ via Express on :3001)
```

---

## Desktop Installers

Build the installer for the current operating system:

```bash
npm run dist
```

Or build a specific installer:

```bash
npm run dist:win # Windows NSIS setup .exe
npm run dist:mac # macOS .dmg installer and .zip archive
```

Output appears in `release/` and includes the operating system and CPU architecture in the filename. Build the Windows installer on Windows and the macOS installer on macOS; macOS code signing/notarization requires an Apple Developer certificate and credentials.

The distribution commands automatically prepare two verified portable runtimes for the current build platform: Python 3.12 with `edge-tts`, and Python 3.11 with Demucs, PyTorch, NumPy, and the `htdemucs` model. Both are copied under `tools/` into the installed app. Build each installer on its target operating system. You may also place platform-compatible FFmpeg tools there:

- Windows: `tools/ffmpeg.exe` and `tools/ffprobe.exe`
- macOS: `tools/ffmpeg` and `tools/ffprobe`

The Python helper and its interpreter are included automatically. On macOS, the build creates the app first, applies a final signature with Electron's JIT entitlements, then creates and verifies the DMG and ZIP with native macOS tools. Running `npm run dist`, `npm run dist:mac`, or `npm run dist:win` fails before packaging if its runtime or signature checks fail.

---

## Project Structure
```
dai-dubber/
├── package.json
├── tsconfig.json                  # renderer (Next.js)
├── next.config.mjs
├── tailwind.config.ts
├── postcss.config.mjs
├── .gitignore
├── public/
│   ├── logo.png
│   └── icon.ico
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── globals.css
│   ├── components/
│   │   ├── Header.tsx
│   │   ├── VideoPreview.tsx
│   │   ├── WorkspaceTools.tsx
│   │   ├── SubtitleTable.tsx
│   │   ├── Timeline.tsx
│   │   ├── RenderModal.tsx
│   │   ├── SettingsModal.tsx
│   │   └── ToastContainer.tsx
│   ├── context/
│   │   └── AppContext.tsx         # global state (React context)
│   └── lib/
│       ├── types.ts
│       ├── time.ts
│       ├── srt.ts
│       ├── storage.ts
│       ├── voices.ts
│       ├── api.ts
│       └── gemini.ts
└── electron/
    ├── tsconfig.json              # main process (CommonJS)
    ├── main.ts                    # Electron entry (starts Express + window)
    ├── server.ts                  # Express API (generate-audio, render, open-folder)
    ├── tools.ts                   # ffmpeg / python path resolution
    ├── types.ts                   # shared payload types
    └── python/
        └── tts.py                 # edge-tts CLI wrapper
```

---

## Architecture Notes

See [the architecture review](docs/architecture.md) for implemented boundaries and the next refactoring steps.
- **Renderer** is a **static Next.js export** (`out/`). In production Electron loads `http://localhost:3001` which serves `out/` + the API.
- **Main process** starts an Express server on **127.0.0.1:3001** with browser origins restricted to the local development and production app.
- **IPC** is HTTP-based (same as original) — keeps the renderer decoupled and simple.
- **TTS** runs `electron/python/tts.py` with the selected profile's voice, pitch, and rate. Ten profiles are available for each subtitle or for all lines: Man, Woman, Grandfather, Grandmother, Boy, Girl, Young man, Young woman, Male narrator, and Female narrator.
  - Male profiles use `km-KH-PisethNeural`; female profiles use `km-KH-SreymomNeural`.
  - Character profiles are distinct pitch/rate presets of these two base voices, not separate recorded speakers. Elders speak lower and slower, children higher and faster, young adults slightly higher and faster, and narrators lower at a measured pace.
  - Transcription selects and preserves a profile for each speaker. Changing a profile clears its old audio; select the affected lines and generate audio again to hear the new voice.
- **Render** uses `fluent-ffmpeg` with a dynamic `filter_complex`:
  - Optional blur boxes crop, blur, and composite selected video regions before image overlays are added.
  - Optional logo and banner images retain their aspect ratio. The logo fits within 20% of the video width/height with a 3% inset; the banner is centered at the bottom, up to full width and 20% height. Branded videos are encoded with H.264; videos without overlays retain video stream copy.
  - Each TTS track → `atempo=speed,adelay=startMs`
  - BGM → `volume=vol,adelay=startMs`
  - Original audio (if not muted) → `anull`
  - Mixed with `amix=normalize=0` then mapped with video (`-c:v copy -c:a aac`).
- **Tools resolution** (`electron/tools.ts`) searches:
  1. `DAI_TOOLS_DIR` env
  2. `process.resourcesPath/tools` (packaged extraResources)
  3. `<app>/tools`
  4. `<app>/../tools` (workspace layout)
  5. `<cwd>/tools`

---

## Settings (persisted to localStorage)
| Key | Description |
|-----|-------------|
| `aiDubberApiKeys` | Array of Gemini API keys (failover order) |
| `aiDubberModel`   | Selected Gemini model (default `gemini-3.5-flash-lite`; app will retry supported Gemini models if the chosen one is unavailable) |
| `aiDubberTempPath` | Folder for generated TTS audio (blank uses the system temp folder's `dai-dubber-audio` on macOS/Linux, `C:\Temp\AIDubber` on Windows) |
| `aiDubberExportPath` | Output folder for rendered video (blank uses `~/Downloads/AIDubber` on macOS/Linux, `C:\Export\AIDubber` on Windows) |
| `aiDubberThemeDark` / `aiDubberThemeLight` | Custom colour palettes |
| `aiDubberMode` | `dark` or `light` |

---

## Gemini Prompt (transcription)
The exact prompt used (from the original app) is embedded in `src/lib/gemini.ts`. It asks for a **JSON array** with fields `start`, `end`, `text` (Khmer), `emotion`, `voice`, `gender` and strict `HH:MM:SS.sss` timestamps.

---

## Troubleshooting
- **"Could not connect to backend render engine"** → Express on :3001 failed to start. Check console for `Backend server error:`.
- **TTS fails with `No module named 'edge_tts'`** → Run `npm run setup:python` in the project folder, then restart the app. If `DAI_PYTHON_PATH` is set, install the requirements with that interpreter or unset the override to use `.venv`.
- **FFmpeg not found** → Put `ffmpeg.exe` / `ffprobe.exe` in `tools/` next to the project or set `DAI_TOOLS_DIR`.
- **FFmpeg "Protocol not found" with a `C:\` output path on macOS/Linux** → Old default paths are migrated automatically. For a custom Windows path, select a local folder in Settings or clear the path to use the native default.
- **Video has no audio track** → Original audio checkbox will have no effect; the render will proceed with TTS + BGM only.

---

## License
MIT — rebuilt for educational / personal use. Original "K2 Studio FREE" branding and assets belong to **Karona**.

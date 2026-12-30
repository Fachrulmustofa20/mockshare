# MockShare

A local-first **Web & Cross-Platform Desktop (macOS, Windows & Linux) Mock API Server and HTTP Client** with multi-project shareable URLs, LAN sharing, Postman/cURL import & export, pass-through proxying, conditional multiple responses, and real-time request logs.

---

## Features

- **Multi-Project, Shareable URLs & LAN Sharing**
  - Organize mock APIs into separate projects, each with its own Base URL (`/m/<slug>`).
  - Copy full endpoint URLs or ready-to-run `cURL` commands directly from the endpoint header.
  - **Share on Same Wi-Fi / LAN** using your detected local IP address so mobile apps or teammates on the same network can hit your local mock endpoints.
- **Pass-Through Proxying**
  - Set an optional **Pass-Through URL** per project to forward unmatched requests to a real upstream API.
- **Folders, Nested Subfolders, Drag-and-Drop & Context Menus**
  - Organize endpoints and HTTP requests into **nested folders** (folders inside folders) with inline breadcrumb paths (`/folder/subfolder/name`).
  - Cross-platform pointer-based **drag and drop** (works smoothly on macOS, Windows, Linux & Web) to reorder items, move requests/endpoints into folders, or move folders into other folders and back to root.
  - **Right-click context menus** on the HTTP Client sidebar (empty panel, folders, requests, and examples) and on open request tabs (`Delete` / `Delete All Tabs`).
  - Import endpoints or HTTP requests from **Postman Collections** or **cURL commands**, and export via the **Export JSON** modal with custom filename and native OS **Save Location** picker.
- **Dynamic Routing & Multiple Response Rules**
  - Supports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and `ANY`, including path parameters (`/users/:id`) and wildcards (`/files/*`).
  - Define multiple response rules per endpoint evaluated by **Priority** (`#1` highest) with an optional **Default Fallback** rule.
  - Match incoming requests by **Headers**, **Query Params**, and **Body** using **Postman-style JSON** or **Field Rules** (dot-notation JSON paths like `user.role`, `$raw`, and operators `equals`, `contains`, `exists`, `regex` with `Match ALL` / `Match ANY`).
- **Custom Responses & Optional Latency**
  - Configure custom HTTP status codes, response headers, and response bodies (with built-in JSON formatting).
  - Optional **Simulate Delay** (`0–30000 ms`, disabled by default) per rule.
- **Built-in HTTP Client**
  - Switch between **Mock API Share** and **HTTP Client** workspaces directly from the navbar menu.
  - **Multi-Tab Workspace** with unsaved-changes confirmation (`Save & Close`, `Don't Save`, `Cancel`) when closing modified tabs, plus `Ctrl + S` / `Cmd + S` quick save in both **HTTP Client** and **Mock API Share**.
  - Paste a `cURL` command into the URL bar to auto-fill method, URL, params, auth, headers, and body, or open the resizable right-hand **cURL Snippet** panel (auto-closes when dragged narrow).
  - Drag and drop the Response panel header to dock it on the **right** (side-by-side) or **bottom**, and resize all panels freely.
  - Supports **Auth** (`None`, `Bearer Token`, `Basic Auth`), **Body** (`none`, `json`, `raw`, `x-www-form-urlencoded`), and **Environments** with `{{variable}}` color highlighting (blue/red), `{` / `{{` autocomplete suggestions, and hover value tooltips across URL, Params, Headers, Auth, and Request Body (plus `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$guid}}`).
  - **JSON Beautifier & Folding**: syntax-highlighted JSON editor & viewer with line numbers, in-response search, `Pretty JSON / Raw` toggle, and collapsible/expandable `{...}` / `[...]` blocks.
  - Run **Before Request** and **Test Scripts** (`pm.test`, `pm.expect`, `pm.environment`, `console.log`) and inspect response body, headers, test results, and console logs.
  - **Examples Workflow**: one-click **Save as Example** from live responses, expandable tree-view examples under each request (with rename & delete), open examples in their own tab, and **Save as Mock Example** to convert any example into a local Mock Endpoint & Rule.
- **Built-in Tester & Live Request Logs**
  - Test mock endpoints directly from the dashboard with **Test Request** (supports `none`, `JSON`, `raw (Text)`, and `x-www-form-urlencoded`, auto-saving unsaved rule edits).
  - Inspect incoming mock requests and HTTP Client traffic in real time via **Live Logs** (Server-Sent Events) with a resizable split between the log list and details pane.
  - **Configurable Log Storage & Auto-Retention**: Choose between persistent **SQLite** or **In-Memory** (RAM-only, cleared on exit) log storage, set **Max Logs Kept** (`100` / `200` / `500` / `1000` per project and mode) and **Auto-Retention** (`By max count`, `1`, `3`, `7`, or `30` days), with automatic 64 KB body truncation and SQLite `VACUUM` when clearing logs.
- **Light & Dark Mode, Configurable Port & Interactive Guide**
  - Toggle between **Light Mode** and **Dark Mode** from the navbar (persisted in `localStorage`).
  - Configure the server port, Default Pass-through URL, and Live Logs storage/retention from the **Settings** modal in the top-right corner (persisted for both Web and Desktop).
  - Built-in interactive spotlight tour for first-time users (re-openable via the `?` button).

---

## Comparison with Similar Tools

| Feature | **MockShare** | **Postman** | **Insomnia** | **Hoppscotch** | **Mockoon** |
| --- | --- | --- | --- | --- | --- |
| **Account / Login Required** | **No** (100% local-first) | Yes (cloud-first) | Optional / pushed | Optional | No |
| **Desktop Tech & Size** | **Tauri v2 (Rust), ~3–6 MB** | Electron (~150–300+ MB) | Electron (~150+ MB) | Tauri / Web | Electron (~100+ MB) |
| **Local Mock API Server** | **Yes** (unlimited projects & routes) | Cloud mock (limited on free plan) | Limited / plugin | No | **Yes** |
| **Conditional Multiple Responses** | **Yes** (headers, query, JSON path, regex, priority) | Example-based matching | No | No | **Yes** |
| **Pass-Through Proxying** | **Yes** (per-endpoint & project fallback) | No | No | No | **Yes** |
| **Built-in HTTP Client & Scripts** | **Yes** (`pm.*` scripts, envs, multi-tab, cURL) | **Yes** | **Yes** | **Yes** | No |
| **Save Response → Example → Mock** | **Yes** (one-click pipeline) | Mock via cloud server | No | No | Manual |
| **LAN / Wi-Fi Sharing** | **Yes** (auto local IP + step-by-step guide) | Cloud URL only | No | No | Manual IP |
| **Real-Time Live Logs (SSE)** | **Yes** (Mock & HTTP Client separated) | Console only | Timeline | No | **Yes** |
| **Postman / cURL Import & Export** | **Yes** (Postman v2.1 & cURL) | Native | **Yes** | **Yes** | Partial (OpenAPI) |
| **Open Source (Non-Commercial)** | **Yes** (PolyForm Noncommercial) | Proprietary | Open-core | **Yes** (MIT) | **Yes** (MIT) |

---

## Installation (Desktop App)

Download the latest installer for your operating system from the [GitHub Releases](https://github.com/Fachrulmustofa20/mockshare/releases) page.

### macOS

1. Download `MockShare_<version>_aarch64.dmg` (or `MockShare_<version>_aarch64.app.tar.gz`).
2. Open the `.dmg` file and drag **MockShare.app** into your **Applications** folder (or extract the `.app.tar.gz` and move `MockShare.app` to `/Applications`).
3. **First-time launch (Gatekeeper):** Because the build is unsigned, macOS may block opening the app. Right-click **MockShare.app** → **Open**, or run:
   ```bash
   xattr -cr /Applications/MockShare.app
   ```

### Windows

1. Download the `.exe` (NSIS installer) or `.msi` installer from Releases.
2. Double-click the installer and follow the setup wizard.
   > **Note (Windows SmartScreen):** If Windows Defender SmartScreen displays *"Windows protected your PC"*, click **More info** → **Run anyway**.
3. Launch **MockShare** from the Start Menu or Desktop shortcut. *(Requires Microsoft Edge WebView2 Runtime, which is pre-installed on Windows 10/11.)*

### Linux

Choose the package format for your distribution:

- **Debian / Ubuntu (`.deb`):**
  ```bash
  sudo apt-get install ./MockShare_*.deb
  ```
  *(Or `sudo dpkg -i MockShare_*.deb && sudo apt-get install -f`)*

- **Fedora / RHEL (`.rpm`):**
  ```bash
  sudo dnf install ./MockShare-*.rpm
  ```

- **Universal (`.AppImage`):**
  ```bash
  chmod +x MockShare_*.AppImage
  ./MockShare_*.AppImage
  ```
  *(On Ubuntu 22.04+, you may need `sudo apt-get install -y libfuse2` to run AppImages.)*

---

## Tech Stack

- **Backend:** Node.js (`v22+` / `v24`, built-in `node:sqlite`), Hono, `@hono/node-server`, TypeScript
- **Frontend:** React 19, Vite 6, Tailwind CSS v4, Lucide Icons, TypeScript
- **Desktop:** Tauri v2 (Rust + native OS WebView, `axum`, `rusqlite`, `reqwest`)

---

## Project Structure

```text
mockshare/
├── client/                 # React + Vite frontend
│   ├── src/
│   │   ├── components/     # Feature & modal components
│   │   ├── components/ui/  # Reusable UI primitives (Button, Input, EnvInput, JsonCode, Dialog, etc.)
│   │   ├── hooks/          # Custom hooks (e.g. pointer-based sidebar DnD)
│   │   └── utils/          # Postman/cURL converters, folder tree, pm script runner
│   └── vite.config.ts
├── server/                 # Hono API & mock engine
│   └── src/
│       ├── db.ts           # SQLite schema, migrations & demo seed
│       ├── matcher.ts      # Path & conditional rule matching engine
│       ├── settings.ts     # Port & guide settings persistence
│       ├── sse.ts          # Live request logs broadcaster
│       └── index.ts        # Management API, mock handler & static serving
├── src-tauri/              # Tauri v2 Rust desktop app & embedded API server
│   ├── src/                # Axum API, SQLite, matcher & pass-through engine
│   ├── Cargo.toml
│   └── tauri.conf.json
└── package.json            # Root scripts
```

---

## Getting Started (Web)

### Prerequisites
- **Node.js `>= 22.5`** (tested on `v24.21.0`, required for built-in `node:sqlite`)
- **npm**

### 1. Install Dependencies

```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 2. Run in Development Mode

```bash
npm run dev
```

- Frontend (Vite): `http://localhost:4784`
- Backend API & Mock Server: `http://localhost:4783`

### 3. Run in Production Mode (Single Server)

```bash
npm run build
npm start
```

The server serves both the web dashboard and mock endpoints on `http://localhost:4783` (or the port configured in Settings / `PORT` env).

---

## Desktop App (Build from Source)

### Prerequisites

- **Node.js `>= 22.5`** & **npm**
- **Rust (stable)** via [rustup](https://rustup.rs/)
- **Platform-specific dependencies:**
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`)
  - **Windows:** [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (*Desktop development with C++*) and WebView2
  - **Linux (Debian/Ubuntu):**
    ```bash
    sudo apt-get update
    sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
    ```

### Run Desktop App in Dev Mode

```bash
npm install
npm --prefix server install
npm --prefix client install
npm run tauri:dev
```

### Build Desktop Installers Locally

```bash
# macOS (.app & .dmg — use CI=true if DMG Finder AppleScript hangs)
CI=true npm run mac:build

# Windows (.exe NSIS & .msi — run on Windows)
npm run win:build

# Linux (.AppImage, .deb & .rpm — run on Linux)
npm run linux:build
```

### Automated Cross-Platform Releases (GitHub Actions)

This repository includes [.github/workflows/release.yml](./.github/workflows/release.yml), which automatically builds native **macOS**, **Windows**, and **Linux** installers on GitHub's runners whenever you push a version tag:

```bash
git tag v1.2.0
git push origin v1.2.0
```

All generated installers (`.dmg`, `.app.tar.gz`, `.exe`, `.msi`, `.AppImage`, `.deb`, `.rpm`) are automatically attached to the GitHub Release.

Desktop data (SQLite database & `settings.json`) is stored in the OS user data directory:
- **macOS:** `~/Library/Application Support/MockShare/data/`
- **Windows:** `%APPDATA%\MockShare\data\`
- **Linux:** `~/.config/MockShare/data/`

---

## Default Ports

| Environment | Default Port | Notes |
| --- | --- | --- |
| Web Backend (`server`) | `4783` | Configurable via UI Settings or `server/.env` |
| Web Frontend (`vite`) | `4784` | Proxies `/api` and `/m` to Web Backend |
| Desktop (`Tauri v2`) | `4785` | Configurable via UI Settings |

---

## Author

- **Fachrul Mustofa** — [https://fachrulmustofa.site/](https://fachrulmustofa.site/)
- Support / Donation: [https://saweria.co/fachrulmustofa](https://saweria.co/fachrulmustofa)

---

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0** ([LICENSE](./LICENSE)).

You are free to view, use, modify, and share this software for **non-commercial purposes** only. Selling, commercial redistribution, or offering this software as a paid service without prior written permission from the author is prohibited.

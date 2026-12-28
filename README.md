# MockShare

A local-first **Web & macOS Desktop Mock API Server** with multi-project shareable URLs, folder organization, conditional multiple responses, simulated latency, and real-time request logs.

---

## Features

- **Multi-Project & Shareable URLs**
  - Organize mock APIs into separate projects, each with its own Base URL (`/m/<slug>`).
  - Copy full endpoint URLs or ready-to-run `cURL` commands directly from the endpoint header.
- **Folders & Drag-and-Drop**
  - Categorize endpoints into collapsible folders (create, rename, and delete with confirmation when a folder contains endpoints).
  - Drag and drop endpoints to reorder them or move them into/out of folders.
  - Resizable endpoints sidebar and response rules panels, plus a top-left toggle button to hide/show the sidebar.
- **Dynamic Routing & Multiple Response Rules**
  - Supports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and `ANY`, including path parameters (`/users/:id`) and wildcards (`/files/*`).
  - Define multiple response rules per endpoint evaluated by **Priority** (`#1` highest) with an optional **Default Fallback** rule.
  - Match incoming requests by **Headers**, **Query Params**, and **Body** using **Postman-style JSON** or **Field Rules** (dot-notation JSON paths like `user.role`, `$raw`, and operators `equals`, `contains`, `exists`, `regex` with `Match ALL` / `Match ANY`).
- **Custom Responses & Optional Latency**
  - Configure custom HTTP status codes, response headers, and response bodies (with built-in JSON formatting).
  - Optional **Simulate Delay** (`0–30000 ms`, disabled by default) per rule.
- **Built-in Tester & Live Request Logs**
  - Test endpoints directly from the dashboard with **Test Request** (supports `none`, `JSON`, `raw (Text)`, and `x-www-form-urlencoded`, auto-saving unsaved rule edits).
  - Inspect incoming requests in real time via **Live Logs** (Server-Sent Events).
- **Configurable Port & Interactive Guide**
  - Update the server port from the **Settings** modal in the top-right corner (persisted for both Web and macOS Desktop).
  - Built-in interactive spotlight tour for first-time users (re-openable via the `?` button).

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
│   │   └── components/ui/  # Reusable UI primitives (Button, Input, Dropdown, Dialog, etc.)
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

## Desktop App (macOS, Windows & Linux)

### Run Desktop App in Dev Mode

```bash
npm run tauri:dev
```

### Build Desktop Installers Locally

```bash
# macOS (.dmg & .zip)
npm run mac:build

# Windows (.exe NSIS & portable — run on Windows or with Wine)
npm run win:build

# Linux (.AppImage, .deb & .tar.gz — run on Linux)
npm run linux:build
```

### Automated Cross-Platform Releases (GitHub Actions)

This repository includes [.github/workflows/release.yml](./.github/workflows/release.yml), which automatically builds native **macOS**, **Windows**, and **Linux** installers on GitHub's runners whenever you push a version tag:

```bash
git tag v1.0.1
git push origin v1.0.1
```

All generated installers (`.dmg`, `.zip`, `.exe`, `.AppImage`, `.deb`, `.tar.gz`) are automatically attached to the GitHub Release.

Desktop data (SQLite database & `settings.json`) is stored in the OS user data directory:
- **macOS:** `~/Library/Application Support/MockShare/data/`
- **Windows:** `%APPDATA%\MockShare\data\`
- **Linux:** `~/.config/MockShare/data/`

> **Note (macOS Gatekeeper):** Since the local build is unsigned, if macOS blocks opening the app, right-click `MockShare.app` → **Open**, or run:
> ```bash
> xattr -cr /Applications/MockShare.app
> ```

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

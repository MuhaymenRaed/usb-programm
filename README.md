# Service Flash USB — سجاد التقني

Electron + React desktop UI for a hardware-locked "Service Flash" USB software manager.

## Stack

- **Electron** — desktop shell, main process, IPC bridge
- **React 18** — UI, function components + hooks only
- **Vite** — dev server / bundler
- Plain CSS with custom properties (no Tailwind, no CSS-in-JS) — see `src/styles/global.css`
- **Tabler Icons** webfont via CDN (`@tabler/icons-webfont`)
- **Inter** (Latin UI) + **Tajawal** (Arabic UI) via Google Fonts

## Project structure

```
service-flash-usb/
├─ electron/
│  ├─ main.js          # Electron main process, window creation, IPC handlers
│  └─ preload.js        # contextBridge — exposes window.serviceFlash to renderer
├─ src/
│  ├─ main.jsx          # React entry, wraps App in LangProvider + ThemeProvider
│  ├─ App.jsx           # Shell layout: Sidebar + TopBar + active tab content
│  ├─ context/
│  │  ├─ ThemeContext.jsx   # dark/light mode, persisted to localStorage
│  │  ├─ LangContext.jsx    # en/ar, sets <html dir="rtl|ltr">, persisted
│  │  └─ strings.js         # full EN/AR string dictionary
│  ├─ components/
│  │  ├─ Sidebar.jsx        # nav rail, USB status pill, theme/lang toggles
│  │  ├─ TopBar.jsx         # page title + search input
│  │  ├─ AppCard.jsx        # software grid tile (install/launch)
│  │  ├─ SectionHeader.jsx  # labeled divider rule
│  │  ├─ SettingRow.jsx     # settings list row wrapper
│  │  ├─ Toggle.jsx         # switch control
│  │  └─ tabs/
│  │     ├─ DriversTab.jsx
│  │     ├─ BrowsersTab.jsx
│  │     ├─ UtilitiesTab.jsx
│  │     ├─ MediaTab.jsx
│  │     ├─ SettingsTab.jsx     # wired to Theme/Lang/Settings contexts
│  │     └─ AboutTab.jsx        # Sajjad Tech company info
│  └─ styles/global.css
├─ index.html
├─ vite.config.js
└─ package.json
```

## Setup

```bash
npm install
npm run dev          # starts Vite + Electron together, with hot reload
```

`npm run dev` runs Vite on `localhost:5173` and waits for it before launching the Electron window pointed at that URL (see `electron:dev` script). DevTools open automatically in dev mode.

## Production build

```bash
npm run build           # outputs static React bundle to /dist
npm run dist             # builds + packages an installer via electron-builder
```

`electron-builder` config lives in `package.json` under `"build"`. It's currently set up for a Windows NSIS installer (`win.target: nsis`) — add `mac`/`linux` blocks if you need other targets. Point `win.icon` at a real `.ico` in `public/`.

## Wiring this to the real USB hardware lock

`electron/main.js` has three stubbed IPC handlers — this is where the real hardware/installer logic goes:

- **`usb:get-status`** — replace with actual USB hardware-ID verification (e.g. `drivelist` npm package to enumerate drives, matched against a signed manifest file written to the USB at provisioning time). The renderer calls this once on `Sidebar` mount via `window.serviceFlash.getUsbStatus()`.
- **`app:launch-installer`** — replace with `child_process.execFile(...)` pointed at the actual installer `.exe` shipped on the USB (e.g. `path.join(usbRoot, 'installers', appId, 'setup.exe')`). Called from `AppCard.jsx` on click.

These are exposed safely to the renderer via `contextBridge` in `electron/preload.js` — `contextIsolation` stays `true` and `nodeIntegration` stays `false`, so the renderer never touches Node directly.

## Adding more apps to a tab

Each tab file (`DriversTab.jsx`, `BrowsersTab.jsx`, etc.) is just a list of `<AppCard>` elements inside `<SectionHeader>`-divided groups. To add software:

```jsx
<AppCard
  icon="ti-brand-chrome"        // any Tabler icon class, see tabler-icons.io
  iconColor="#4A9EE8"            // optional accent color
  iconBg="rgba(60,140,220,0.12)" // optional matching tint background
  name="Google Chrome"
  version="v120.0.6099"
  action="install"               // "install" (download icon) or "launch" (play icon)
  appId="chrome"                 // optional — passed to launchInstaller IPC call
/>
```

## Adding new tabs

1. Create `src/components/tabs/YourTab.jsx` following the existing pattern.
2. Register it in `TAB_COMPONENTS` in `App.jsx`.
3. Add a nav entry to `NAV_ITEMS_SOFTWARE` / `NAV_ITEMS_SYSTEM` in `Sidebar.jsx`.
4. Add `nav*`, `hdr*Sub`/`hdr*` keys to **both** `en` and `ar` blocks in `src/context/strings.js` — every UI string must have both translations or it'll render `undefined`.

## Theming

All colors are CSS custom properties on `:root` / `[data-theme='light']` in `global.css`. There is no separate light-mode stylesheet — overriding the variables is enough since every component consumes `var(--...)`. To adjust the accent color, change `--amber` (and its `-dim`/`-glow` derivatives) in one place.

## RTL

Arabic mode flips the whole layout using CSS logical properties (`inset-inline-start/end`, `border-inline-end`, `margin-inline-start`) rather than hardcoded `left`/`right`, driven by `<html dir="rtl">` set in `LangContext.jsx`. No mirrored duplicate stylesheet needed.

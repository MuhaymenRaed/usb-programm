# Sajad Tech — سجاد تيك

Offline-first software manager for PC technicians. Ships on a USB stick: the
technician plugs it into a machine with no working internet, picks what is
needed from a full library of software, and gets it in the Downloads folder.

The one thing that ever goes online is the app's own update check, and only
when there is a connection: new versions are published as GitHub releases and
installed copies update themselves — see [docs/RELEASING.md](docs/RELEASING.md).

## How it works

The catalog **is the `software/` folder** — there is no hard-coded app list and
no program is ever fetched from the internet. `electron/services/offlineCatalog.js` scans the
folder and turns whatever it finds into categories and apps;
`electron/services/library.js` owns the other direction, writing into it.

Software gets in three ways, all producing the same layout on disk:

1. **The Library dashboard** — drag installers onto the drop zone, or pick them
   with Windows' own multi-select dialog, then set the name, description, icon
   and **one or more categories**.
2. **Explorer** — copy an app folder into `software/<category>/`. A recursive
   `fs.watch` picks it up and the list refreshes on its own.
3. **Rescan** — the manual fallback, in the sidebar and in Settings.

The folder is created by the installer (`build/installer.nsh` →
`$INSTDIR\software`) and filled in with its category scaffold, `_category.json`
sidecars and a README the first time the app runs. It is deliberately **not**
removed on uninstall — the library belongs to the technician, is often tens of
gigabytes, and survives updates.

### What the library accepts

**Anything.** There is no extension whitelist anywhere in the pipeline — not in
the file dialog, not in the drop zone, not in the scanner. A file's extension
only decides how it is described, never whether it is admitted:

| Extension | Kind |
| --- | --- |
| `.exe .msi .msix .appx` | `install` — a program |
| `.cmd .bat .ps1 .reg .vbs` | `run` — a script |
| `.rar .zip .7z .iso .tar .gz .cab` | `reveal` — an archive |
| *everything else* | `copy` — the file **is** the item |

Every one of them has the same single action, **download**, so a WinRAR set, a
`.gho` image, a licence key `.txt` or a folder of documents are all first-class
library items.

The one thing that is *not* listed is a genuinely empty folder, and even that is
reported in the dashboard rather than dropped in silence. Three separate limits
guard the scan and none of them can hide content:

- `DATA_DIRS` / `MAX_PAYLOAD_DEPTH` — bound where a **payload** may be found, so
  a cached installer under `Download/` is never mistaken for the app itself.
- `SIZE_BUDGET` / `MAX_WALK_DEPTH` — bound how long **measuring** may take.
- `hasAnyFile()` — decides **existence**, exactly and exhaustively, returning on
  the first file it sees.

Conflating the first with the last is what once made a folder whose contents
lived under `data/` or `downloads/` vanish from the catalog entirely.

### One app, several categories

An app physically lives in exactly one folder. Extra shelves are declared as
references:

```jsonc
// software/09 - Utilities/Driver Booster/_app.json
{
  "name": "Driver Booster",
  "desc": "Finds and updates missing device drivers.",
  "categories": ["utilities", "drivers"],   // appears under BOTH
  "icon": "icon.png",
  "run": "Setup.exe"
}
```

The scanner's placement pass pushes the *same* app object onto each category, so
a three-category app is still one copy on disk, one id, one icon extraction, and
one row of download state shared by all three appearances.

### Icons and descriptions

- An icon the admin chose wins; otherwise the icon embedded in the installer is
  extracted through the Windows Shell.
- Archives and scripts skip extraction — Windows would hand back the icon of
  whatever is registered for `.rar`, making every archive look identical.
- Anything left over gets a **lettered tile**: the first character of the name
  over a hue derived from that name (`src/lib/appIdentity.js`), so it is stable
  across restarts, rescans and both themes.
- An app with no description gets a factual generated one
  (`src/lib/describe.js`) rather than an empty panel.

## Stack

- **Electron** — main process, IPC bridge, all filesystem work
- **React 18** — function components + hooks only
- **Vite 8** — dev server / bundler
- Plain CSS with custom properties — `src/styles/global.css`
- **Tabler Icons** webfont, bundled locally (woff2 only)
- **System fonts** — nothing is fetched at runtime; the app has no network
  dependency of any kind and a strict `default-src 'self'` CSP enforces it

## Project structure

```
electron/
├─ main.js                     # window, IPC
├─ preload.js                  # contextBridge → window.serviceFlash
├─ libraryPaths.js             # where software/ may live (reader + writer agree)
├─ updateConfig.js             # how often to look for updates, "Later", stalls
└─ services/
   ├─ updates.js               # the app's own updates: look, download, install
   ├─ installedCopy.js         # installed by setup, or a copied folder?
   ├─ updateLog.js             # logs/updates.log, nothing personal in it
   ├─ exeIcon.js               # reads sharp icons straight out of .exe files
   ├─ offlineCatalog.js        # READS software/ → categories + apps
   ├─ library.js               # WRITES software/: provision, add, remove, watch
   ├─ fileIcons.js             # extracts real program icons, caches to disk
   ├─ downloads.js             # selection → Downloads folder, progress, cancel
   ├─ jobQueue.js              # concurrency limit
   ├─ shellIdentity.js         # taskbar icon: one shortcut per app id
   ├─ cancellationToken.js
   └─ systemInfo.js            # one PowerShell CIM query for the hardware page

src/
├─ main.jsx                    # provider stack
├─ App.jsx                     # shell + routing
├─ context/
│  ├─ CatalogContext.jsx       # the scan → categories/apps, live on folder change
│  ├─ DownloadsContext.jsx     # ONE ipc listener → keyed store of download state
│  ├─ UpdatesContext.jsx       # the updater's state, as the main process sends it
│  ├─ SelectionContext.jsx     # multi-select across every category
│  ├─ ThemeContext / LangContext / SettingsContext
│  └─ strings.js               # EN/AR chrome strings (app names come from disk)
├─ components/
│  ├─ AppItem.jsx              # one program; its shape comes from CSS alone
│  ├─ AppIcon.jsx              # real icon → glyph → lettered tile
│  ├─ AppStream.jsx            # the one list renderer (infinite scroll)
│  ├─ ViewMenu.jsx             # shape (icons · circles · honeycomb · cards · list) and size
│  ├─ Backdrop.jsx             # the living background (lib/silk.js draws it)
│  ├─ UpdateCard.jsx           # the update card at the foot of the sidebar
│  ├─ SectionHeader.jsx        # tri-state select-all for a whole category
│  ├─ SelectionBar.jsx         # "N selected · Download all"
│  ├─ AppDetail.jsx            # description drawer + remove
│  ├─ DownloadsPanel.jsx       # draggable list of downloads
│  └─ tabs/ ExploreTab · CategoryTab · LibraryTab · SystemInfoTab · SettingsTab · AboutTab
├─ hooks/ useInfiniteList · useView · useMediaQuery
├─ styles/ global.css · views.css (the five shapes) · updates.css
└─ lib/ keyedStore · filter · iconLoader · stageLabels · silk · scenes · morph · updateText

scripts/  update-feed.cjs · release.cjs · changelog.cjs
tests/    npm test — the updater, the release checks, the install identity
.github/workflows/release.yml — a version tag builds and publishes a release
```

## Setup

```bash
npm install
npm run dev       # Vite on :5173 + Electron pointed at it
npm run dist      # build + package a Windows NSIS installer into release/
npm run dist:lite # …the same, but with an EMPTY category scaffold
npm test          # the updater and the release checks, no Electron needed
npm run brand     # regenerate every icon and the setup art from build/brand/sajad-tech.png
```

`npm run dist` ships **the whole of `software/` inside the installer**. That is
the product: a technician runs setup on a machine with no internet and finds
every program already in the list. The installer is therefore as large as the
library — plan for a gigabyte or more, and expect `store` compression (LZMA on
already-compressed installers costs minutes and saves almost nothing).

`npm run dist:lite` (`SF_BUNDLE_LIBRARY=0`) ships only the `_category.json`
sidecars, so the app starts with the eleven empty shelves and nothing on them.
Use it when the library will travel separately — on the USB stick next to
the app, or filled in afterwards from the Library page — and to update a PC
that already has its library: the lite setup is small and changes nothing in it.

Setups are named `Sajad-Tech-Setup-<version>.exe` (lite, the one published as
an update) and `Sajad-Tech-Setup-<version>-with-library.exe`.

## Updates

### The app updates itself

From 2.3.0 on, an installed copy looks for a newer GitHub release a little after
it starts and then every six hours or so, quietly, and only when there is a
connection. When it finds one, a small card at the foot of the sidebar says so,
with *What's new*. Nothing is downloaded until **Update now**, nothing installed
until **Restart and install**: then the app closes, the setup runs silently and
the app opens again — same folder, same library, same settings. *Later* keeps
quiet about that version for a day. Settings → Updates has *Check now*.

- Downloads are checked against the SHA-512 in the release; a damaged file is
  thrown away. Only the parts of the setup that changed are downloaded.
- It never installs while programs are being copied or added to the library.
- If the setup did not complete (a refused administrator prompt, an
  antivirus), the next start says so and offers to try again.
- A copy run from a folder it was not installed into (a USB stick) does not
  update itself: the update would install a second copy on that PC.
- Everything is logged to `%APPDATA%\service-flash-usb\logs\updates.log`.

How to publish a version: [docs/RELEASING.md](docs/RELEASING.md).

### Every setup installs over the previous version

Run a newer setup on a PC that already has the app and it **updates in place**:
same folder, same settings, same library, shortcuts renamed if needed. Nothing
has to be uninstalled first. What makes that work, and must stay as it is:

| Keep unchanged | Why |
| --- | --- |
| `appId` / `nsis.guid` in `electron-builder.config.js` | how setup finds the installed copy |
| `executableName: 'Service Flash USB'` | running-app check, taskbar pins, and the install folder name |
| `name` in `package.json` | settings live in `%APPDATA%\service-flash-usb` (pinned in `main.js`) |
| `version` — always **raise** it | so each setup is recognisably newer |

The product name people see (`productName`, `shortcutName`) can change freely —
that is how Service Flash USB became **Sajad Tech** without breaking updates.

The library is protected three ways (`build/installer.nsh`):

1. Setup **parks** `software/` beside the install folder while the old version
   is removed, then puts it back — so even an old uninstaller can't touch it.
2. Setup **never unpacks into** `software/`: a full setup's library goes to
   `$INSTDIR\library-seed`, and the app moves in only what is missing on its
   first run (`absorbShippedLibrary`). The technician's files are never overwritten.
3. The uninstaller removes program files one by one and **leaves
   `$INSTDIR\software` behind**. On a full build that folder is as large as
   the library, so remove it by hand if you really want the space back.

If setup is ever interrupted after parking the library, the app finds
`<install folder>.library-update` on its next start and puts it back.

The lite setup leaves a copy of itself in `%LOCALAPPDATA%\service-flash-usb-updater`:
the next update is made from it, downloading only what differs. The setup with
the library removes its copy at once (it would be gigabytes no update can use),
and uninstalling removes the folder.

The library lands in `$INSTDIR\software`, which is the first place
`libraryPaths.js` looks. Setup is **per-user**, so that folder is writable
without UAC and the installed app can add software to it exactly as it does
when run from source. The resolver falls back to `resourcesPath`, then
`%LOCALAPPDATA%`, then the project root in development.

## Downloading: the app never runs anything

The only action is **download**: the selection is copied, unchanged, into the
user's Downloads folder (`downloads.js` → `library.exportApp`). There used to be
an *Install* button as well. It executed the file, which for a driver script
meant a bare command window in front of the technician and everything else
stuck in the queue behind it — so it was removed, along with the code that
could start a process. Keep it that way. The processes the app does start are
all hidden (`windowsHide` is essential — the packaged app has no console, so
Windows would open one): the PowerShell query on the Device info page, one
`reg.exe` query at startup to tell an installed copy from a copied folder, and
the app's own setup when the user presses *Restart and install*.

- Two copies run at a time; the rest wait and can be cancelled.
- Names are reserved while a copy runs, so two programs that are both called
  `setup.exe` become `setup.exe` and `setup (2).exe` instead of colliding.
- A cancelled or failed copy removes what it wrote, and closing the window
  mid-download asks first: half a setup file looks exactly like a whole one.
- The panel opens when a download starts and again when the last one finishes.
  Each finished program has *Open file location*, and the footer opens Downloads.

## The taskbar icon

Windows draws the icon of whichever Start Menu shortcut carries the app's
AppUserModelID — not the window's own icon. Three rules keep that correct:

- Development uses its own id (`….dev`), or `npm run dev` registers an
  `Electron.lnk` that answers for the installed app.
- The notification CLSID is fixed; Electron otherwise generates one per run and
  rewrites the shortcut, losing its icon.
- The icon ships as `resources/sajad-tech.ico`. Windows caches icons by path, so
  **a redesigned icon needs a new file name** (`electron-builder.config.js`,
  `main.js`, `installer.nsh`).

`shellIdentity.js` repairs existing shortcuts and pins on the first launch after
an update.

## Performance notes

These are load-bearing, not micro-optimisations — the catalog can be several
hundred rows and downloads emit progress many times a second:

- `lib/keyedStore.js` gives selection and download state **per-key subscriptions**.
  A row re-renders only when *its* app changes; ticking a checkbox or streaming
  progress does not repaint the list.
- There is exactly **one** `downloads:progress` IPC listener for the whole UI.
- `useInfiniteList` reveals rows a chunk at a time via IntersectionObserver.
- Icons are lazy, concurrency-limited, memoised in the renderer and cached to
  disk in `userData/icon-cache-2` (the 256 px icon inside each .exe, read by
  `exeIcon.js` — far sharper than the 48 px Windows hands out).
- The background (`lib/silk.js`) has no fine detail, so it is drawn at 384 px
  and scaled up: about half a percent of a CPU while it drifts, nothing at all
  while another window is in front. A PC that cannot hold 30 frames a second
  gets a lighter version, then a still picture; without a graphics driver, or
  with Windows' animations turned off, it is a still gradient from the start.
  Its brightness is kept inside the range where every text colour that lies on
  it still has 4.5 : 1 contrast, for any category colour.
- The five program views are one DOM shaped by CSS (`views.css`): changing
  view moves the visible programs with a view transition, nothing remounts.
- Multi-category apps are shared by reference, never copied.
- Adding an app streams files over 32 MB (so a 5 GB ISO has a real progress bar)
  and uses `fs.copyFile` below that, where the kernel copy is faster than any
  progress reporting is worth.
- The folder watcher is debounced: copying a big folder fires hundreds of
  events and triggers exactly one rescan.
- The Tabler webfont ships as woff2 only (a Vite plugin rewrites the
  `@font-face`), cutting ~5.4 MB of eot/ttf/woff from the build.

## Theming and RTL

All colours are custom properties on `:root` / `[data-theme='light']` in
`global.css`; there is no second stylesheet. The palette is taken from the
brand photograph: warm graphite surfaces, ivory type, and the champagne gold of
the ring as the only accent — spent on the brand mark, the primary action,
selection and progress. Latin text is Segoe UI; Arabic is IBM Plex Sans Arabic,
bundled (`src/styles/fonts.css`), so nothing is ever fetched. Depth is expressed as tone first
and shadow second — surfaces step through `--surface`…`--surface-4`, and only
genuinely floating things (drawer, downloads panel, action bar) cast a shadow.

Arabic flips the entire layout via CSS logical properties (`inset-inline`,
`margin-inline`, `border-inline-end`) driven by `<html dir="rtl">` — no mirrored
duplicate rules. Mixed number/latin runs are wrapped in `<bdi>` so
"12 Pro · 287 B" doesn't get reordered in RTL.

`public/theme-boot.js` applies the saved theme and direction before first paint,
so there's no flash of the wrong palette. It's an external file because the CSP
forbids inline scripts.

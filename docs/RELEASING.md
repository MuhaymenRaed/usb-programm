# Releasing a new version

From now on every installed copy of Sajad Tech updates itself from this
repository's GitHub releases. A release is one tag push:

```
change the code → raise the version → push a tag
→ GitHub builds and publishes the setup
→ installed copies find it (within about six hours, or at once with "Check now")
→ the user presses Update now, then Restart and install
→ the app closes, updates itself and opens again
```

Nothing is downloaded until the user presses **Update now**, and nothing is
installed until they press **Restart and install**.

## Once, before the first release

1. **Create the repository on GitHub, public.** Installed copies read releases
   without signing in, so they can only see the releases of a public
   repository. (Source you want to keep private: see *A private repository*
   below.) The release workflow refuses to publish to a private one.
2. **Say where it is,** in `package.json` (done: this app publishes to
   [github.com/MuhaymenRaed/usb-programm](https://github.com/MuhaymenRaed/usb-programm)):

   ```json
   "repository": { "type": "git", "url": "https://github.com/MuhaymenRaed/usb-programm.git" }
   ```

   Every setup you build from then on, on any PC, carries this address, and it
   is also the default for `git remote`:

   ```
   git remote add origin https://github.com/OWNER/REPO.git
   git push -u origin main
   ```

   The address is written into each setup when it is built, and an installed
   copy keeps asking that repository for as long as it is installed. **Never
   rename, move or delete the repository** once a setup has been given out — and
   keep the owner account: GitHub gives a deleted or renamed name to whoever
   asks for it next, and that person's releases would reach your users.
3. **Allow the workflow to publish.** Settings → Actions → General → Workflow
   permissions: *Read and write permissions* (if your account or organisation
   restricts it; the workflow asks for exactly `contents: write`).
4. **Publish version 2.3.0** with the steps below. Give its setup
   (`Sajad-Tech-Setup-2.3.0.exe`, from the release page) to every PC once, by
   hand: it installs over any earlier version and keeps the library and the
   settings. Every version after it arrives by itself.

## Every release

1. Write down what changed, in `CHANGELOG.md`, under a new heading:

   ```markdown
   ## 2.3.1

   ### English
   - What is new, in a sentence a technician understands.

   ### العربية
   - الشيء نفسه بالعربية.
   ```

   The app shows the English section to English users and the Arabic one to
   Arabic users, under *What's new*, before anything is downloaded.
2. Raise the version — three numbers, always higher than the last:

   ```
   npm version 2.3.1 --no-git-tag-version
   git commit -am "2.3.1"
   ```
3. Tag it and push both:

   ```
   git tag v2.3.1
   git push origin main v2.3.1
   ```
4. Watch the **Actions** tab. The *Release* workflow:
   - stops at once if the tag is not `v` + the version in `package.json`, if
     the repository is private, or if that version is already published;
   - installs exactly what `package-lock.json` locks (`npm ci`) and runs the tests;
   - builds the lite setup (`npm run dist:lite`) — the software library is never
     part of an update;
   - checks that the setup, its blockmap and `latest.yml` belong together
     (version, size, SHA-512) and that the address inside the app is this
     repository;
   - uploads them to a **draft** release, compares what arrived, and only then
     publishes it. Installed copies cannot see a draft, so they never meet a
     release with a file missing.

That is all. Within a few hours every copy that is open and online sees the new
version; a copy that is closed sees it the next time it opens.

### What is published

| File | What it is |
| --- | --- |
| `Sajad-Tech-Setup-2.3.1.exe` | the lite setup — the same file that installs the app by hand |
| `Sajad-Tech-Setup-2.3.1.exe.blockmap` | lets an installed copy download only the parts that changed |
| `latest.yml` | version, size and SHA-512 of the setup, and the release notes |

All three are made by electron-builder; none of them is ever written by hand.
The app refuses a setup whose SHA-512 does not match `latest.yml`.

### Never

- **Never publish the same version twice**, and never edit the files of a
  published release. Copies that already downloaded it would be holding a
  different file. Something wrong? Publish the next version.
- **Never lower the version.** Installed copies ignore anything older than what
  they run.
- **Never change** `appId`, `executableName` or `nsis.guid` in
  `electron-builder.config.js`, the `name` in `package.json`, or
  `USER_DATA_DIR_NAME` in `electron/main.js`. They are how a setup finds the
  copy it updates and where the settings live; `npm test` fails if one moves.
- **Never put a token anywhere in the app or the config.** The workflow uses
  GitHub's own short-lived token, which is never part of the build.
- **Never mark a release as a pre-release** expecting it to be offered: only
  normal, published releases reach users.

## Building by hand

```
npm ci
npm test
npm run dist:lite     # release/Sajad-Tech-Setup-<version>.exe (+ blockmap, latest.yml)
npm run dist          # release/Sajad-Tech-Setup-<version>-with-library.exe
npm run release:verify
```

A setup built by hand carries the same address as the one GitHub builds
(`package.json` → `repository`, else `git remote origin`). Without either, it is
a perfectly good setup that simply does not update itself; the build says so,
and so does Settings → Updates. The setup *with* the library is never published
as an update, but a copy installed from it takes updates like any other.

## A private repository

Installed copies cannot read the releases of a private repository without a
token, and a token inside the app could be read out of it by anyone. So the
source can stay private, but the releases have to live somewhere public:

1. Create a second, **public** repository just for releases (it holds no code;
   one README commit is enough).
2. In the private repository: Settings → Secrets and variables → Actions →
   - variable `RELEASES_REPO` = `OWNER/RELEASES-REPO`
   - secret `RELEASES_TOKEN` = a fine-grained token with *Contents: Read and
     write* on that releases repository only.
3. Releases are then published there, and every setup points there. The token
   stays in GitHub's secret store; it is used to upload and never reaches a
   setup.

What the public sees is what any user of a setup already has: the setup itself.
If even that must stay private, updates need a small server of your own that
checks who is asking before handing out the file — a different design, not
included here.

## Code signing

The setups are not signed today. That works, but Windows SmartScreen warns
the first time a new setup is run by hand, and some antivirus programs are
more suspicious of unsigned programs that update themselves.

To sign: buy a code-signing certificate (an OV or EV certificate from a
certificate authority, or Azure Trusted Signing), then in the repository's
Actions secrets set `CSC_LINK` (the .pfx, base64) and `CSC_KEY_PASSWORD`, and pass
them to the *Build the setup* step as environment variables. electron-builder
signs the setup and writes the publisher name into the app; from that version
on, the app **refuses any update not signed by the same publisher**. Plan for
that: once the first signed version is out, every later one must be signed
with a certificate for the same name. Never put the certificate or its password
in the repository.

## When a PC does not update

- **Settings → Updates** says where things stand and has *Check now*.
- The log: `%APPDATA%\service-flash-usb\logs\updates.log` (and
  `updates.old.log`) — every look, what was found, downloads, installs and
  errors, without anything personal in it.
- "This copy runs from a folder": a copy started from a folder it was not
  installed into (a USB stick) never updates itself — an update would install
  a second copy on that PC. Install it, or update the stick by hand.
- "The installation was not completed": the setup was stopped — most often a
  *No* to Windows' administrator prompt on a PC where the app was installed for
  all users, or an antivirus. The version that was there keeps working; *Try
  again* repeats it.
- Downloads go to `%LOCALAPPDATA%\service-flash-usb-updater`. Uninstalling the
  app removes that folder.

## How it fits together

| Piece | Where |
| --- | --- |
| When to look, download, install; errors | `electron/services/updates.js` |
| How often, how long "Later" lasts | `electron/updateConfig.js` |
| Is this an installed copy | `electron/services/installedCopy.js` |
| The log | `electron/services/updateLog.js` |
| Bridge to the page (only "go" commands) | `electron/preload.js` → `updates` |
| The card and the Settings row | `src/components/UpdateCard.jsx`, `UpdateSetting.jsx` |
| Wording, English and Arabic | `src/lib/updateText.js` |
| Where updates come from | `scripts/update-feed.cjs` |
| Release checks and publishing | `scripts/release.cjs`, `.github/workflows/release.yml` |
| Setup: keeps the library, cleans up | `build/installer.nsh` |

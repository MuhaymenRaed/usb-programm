/**
 * The parts of a release that a script checks better than an eye.
 * Run by .github/workflows/release.yml; each can also be run by hand.
 *
 *   node scripts/release.cjs check [tag]  the tag, package.json and the repository
 *                                         agree, and that version is not out yet
 *   node scripts/release.cjs verify       release/ holds one complete, matching set
 *   node scripts/release.cjs publish      draft → upload → compare → publish
 *
 * check and publish use the GitHub CLI (gh) with GH_TOKEN, as the workflow
 * provides them. Nothing here ever writes a token anywhere.
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { updateFeed } = require('./update-feed.cjs');
const { notesFor } = require('./changelog.cjs');

const ROOT = path.join(__dirname, '..');
const RELEASE = path.join(ROOT, 'release');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};

const gh = (args, options = {}) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();

function ghOrNull(args) {
  try {
    return gh(args);
  } catch {
    return null;
  }
}

function feedOrStop() {
  const feed = updateFeed();
  if (!feed) stop('No GitHub repository to publish to. Set "repository" in package.json, or see docs/RELEASING.md.');
  return { ...feed, name: `${feed.owner}/${feed.repo}` };
}

/** The release named after this tag, or null. */
function existing(tag, repo) {
  const json = ghOrNull(['release', 'view', tag, '--repo', repo, '--json', 'isDraft,url,assets']);
  return json ? JSON.parse(json) : null;
}

/* ── check ── */

function check(tag = process.env.GITHUB_REF_NAME) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag || '')) {
    stop(`"${tag}" is not a release tag. Tags look like v${version}: three numbers, nothing after them.`);
  }
  if (tag !== `v${version}`) {
    stop(`The tag is ${tag} but package.json says ${version}. Change one of them so they match.`);
  }

  const feed = feedOrStop();
  console.log(`Publishing to github.com/${feed.name} (from ${feed.source})`);

  // Installed copies read releases without signing in. In a private repository
  // they would find nothing, and nobody would notice until they wondered why.
  const visibility = ghOrNull(['api', `repos/${feed.name}`, '--jq', '.private']);
  if (visibility === null) stop(`github.com/${feed.name} cannot be read. Does it exist, and can this token see it?`);
  if (visibility !== 'false') {
    stop(`github.com/${feed.name} is private: installed copies could not see its releases. `
      + 'Publish to a public repository instead: see "A private repository" in docs/RELEASING.md.');
  }

  const release = existing(tag, feed.name);
  if (release && !release.isDraft) {
    stop(`${tag} is already published (${release.url}). A published version is never replaced: raise the version.`);
  }
  if (!notesFor(version)) console.warn(`::warning::CHANGELOG.md has no "## ${version}" section; the release will have no notes.`);
  console.log(`${tag} is ready to be built.`);
}

/* ── verify ── */

const sha512 = (file) => crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64');

/** The files to publish, after making sure they are one complete, matching set. */
function verify() {
  const yaml = require('js-yaml');
  const latest = path.join(RELEASE, 'latest.yml');
  if (!fs.existsSync(latest)) stop('release/latest.yml is missing. Was this a lite build with an update address?');

  const info = yaml.load(fs.readFileSync(latest, 'utf8'));
  if (info.version !== version) stop(`latest.yml is for ${info.version}, package.json says ${version}.`);
  const [file] = info.files || [];
  if (!file?.url || !file.sha512) stop('latest.yml names no file, or no checksum.');

  const setup = path.join(RELEASE, file.url);
  const blockmap = `${setup}.blockmap`;
  for (const needed of [setup, blockmap]) {
    if (!fs.existsSync(needed)) stop(`${path.basename(needed)} is missing from release/.`);
  }
  if (/\s/.test(file.url)) stop(`"${file.url}" has spaces, which GitHub would rename.`);
  if (fs.statSync(setup).size !== file.size) stop(`${file.url} is not the size latest.yml says.`);
  if (sha512(setup) !== file.sha512) stop(`${file.url} does not match the checksum in latest.yml.`);

  // The address inside the app is the one this release goes to.
  const feed = feedOrStop();
  const inside = fs.readFileSync(path.join(RELEASE, 'win-unpacked', 'resources', 'app-update.yml'), 'utf8');
  const config = yaml.load(inside);
  if (`${config.owner}/${config.repo}` !== feed.name || config.provider !== 'github') {
    stop(`The app would look for updates at ${config.owner}/${config.repo}, but this goes to ${feed.name}.`);
  }
  if (config.token) stop('app-update.yml carries a token. It must never be shipped.');

  const files = [setup, blockmap, latest];
  for (const one of files) console.log(`ok  ${path.basename(one)}  ${fs.statSync(one).size} bytes`);
  return { files, feed };
}

/* ── publish ── */

async function publish() {
  const tag = `v${version}`;
  const { files, feed } = verify();
  const repo = feed.name;

  const before = existing(tag, repo);
  if (before && !before.isDraft) stop(`${tag} is already published (${before.url}).`);
  if (before) {
    console.log('Removing the draft an earlier, unfinished run left behind.');
    gh(['release', 'delete', tag, '--repo', repo, '--yes']);
  }

  const notesFile = path.join(os.tmpdir(), `notes-${version}.md`);
  fs.writeFileSync(notesFile, notesFor(version) || `Version ${version}`);

  // A draft first: installed copies cannot see it, so they never meet a release
  // that is still missing a file.
  gh(['release', 'create', tag, ...files, '--repo', repo, '--draft', '--title', `Sajad Tech ${version}`, '--notes-file', notesFile]);

  const draft = existing(tag, repo);
  for (const file of files) {
    const asset = draft?.assets?.find((one) => one.name === path.basename(file));
    if (!asset || asset.size !== fs.statSync(file).size) {
      stop(`${path.basename(file)} did not arrive complete. The release stays a draft; run the workflow again.`);
    }
  }

  gh(['release', 'edit', tag, '--repo', repo, '--draft=false', '--latest']);
  console.log(`Published: https://github.com/${repo}/releases/tag/${tag}`);

  // What installed copies will see, from where they will see it.
  const url = `https://github.com/${repo}/releases/latest/download/latest.yml`;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const response = await fetch(url);
      const text = response.ok ? await response.text() : '';
      if (text.includes(`version: ${version}`)) {
        console.log(`Installed copies now see ${version}.`);
        return;
      }
    } catch {
      /* not there yet */
    }
    await new Promise((resolve) => { setTimeout(resolve, attempt * 5000); });
  }
  stop(`The release is published, but ${url} does not show ${version} yet. Check it in a few minutes.`);
}

/* ── command line ── */

const commands = { check, verify, publish };
const [command, ...args] = process.argv.slice(2);
if (!commands[command]) {
  console.error('Use: node scripts/release.cjs check [tag] | verify | publish');
  process.exit(2);
}
Promise.resolve()
  .then(() => commands[command](...args))
  .catch((err) => {
    console.error(err instanceof Stop ? `::error::${err.message}` : err);
    process.exit(1);
  });

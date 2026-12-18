/**
 * Where a setup will look for its updates: a GitHub repository, "owner/name".
 *
 * Decided when the setup is BUILT and written into it (resources/app-update.yml),
 * so an installed copy always asks the repository it was published in, for as
 * long as it is installed. Nothing is invented: when no repository can be found
 * a local build simply has no updates, and the release workflow refuses to run.
 *
 * In order of preference:
 *   1. SF_RELEASES_REPO — the release workflow sets it to the repository it
 *      publishes to, so the two can never disagree
 *   2. "repository" in package.json
 *   3. the git remote "origin"
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const NAME = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

/** "owner/name" out of anything GitHub-like, or null. */
function parseRepo(value) {
  if (!value) return null;
  const text = String(typeof value === 'object' ? value.url || '' : value).trim();
  const match = text.match(/^(?:git\+)?(?:https?:\/\/|ssh:\/\/git@|git@)github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i)
    || text.match(/^(?:github:)?([^/:\s]+\/[^/\s]+)$/);
  const name = match?.[1];
  return name && NAME.test(name) ? name : null;
}

function fromPackage(projectDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    return parseRepo(pkg.repository);
  } catch {
    return null;
  }
}

function fromGit(projectDir) {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: projectDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    return parseRepo(url);
  } catch {
    return null; // no git, or no remote
  }
}

/**
 * @returns {{ owner: string, repo: string, source: string } | null}
 */
function updateFeed({ projectDir = path.join(__dirname, '..'), env = process.env } = {}) {
  const given = env.SF_RELEASES_REPO;
  if (given) {
    const name = parseRepo(given);
    if (!name) throw new Error(`SF_RELEASES_REPO is not a GitHub repository: "${given}"`);
    return split(name, 'SF_RELEASES_REPO');
  }
  const fromPkg = fromPackage(projectDir);
  if (fromPkg) return split(fromPkg, 'package.json');
  const remote = fromGit(projectDir);
  if (remote) return split(remote, 'git remote origin');
  return null;
}

function split(name, source) {
  const [owner, repo] = name.split('/');
  return { owner, repo, source };
}

module.exports = { updateFeed, parseRepo };

const fsp = require('fs/promises');

/**
 * Reads Windows program files from the outside.
 * ─────────────────────────────────────────────────────────────────────────────
 * Two questions are answered from here without ever starting the file: which
 * icon it carries (exeIcon.js) and what kind of setup it is (setup/setupType.js).
 *
 * Only a few kilobytes are read, at the offsets the headers point to — never
 * the whole file — so a 900 MB setup is as quick as a small one. Nothing is
 * executed, and every offset is checked: these files come from anywhere.
 *
 * Layout being followed (Microsoft PE/COFF specification):
 *   DOS header → PE header → section table → data directory 2 → resource tree
 *   and, behind the last section, whatever the maker appended: a setup's payload
 */

const SUBDIRECTORY = 0x80000000;
const RT_VERSION = 16;
const RT_MANIFEST = 24;

const MAX_TEXT = 256 * 1024;
/** Enough of a payload to recognise it: its first bytes and its last. */
const HEAD = 1024 * 1024;
const TAIL = 64 * 1024;
/** Enough of the program in front of the payload to find a name in it. */
const BODY = 3 * 1024 * 1024;

async function readAt(handle, position, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead < length) throw new Error('short read');
  return buffer;
}

/** Headers and sections. Throws when the file is not a Windows program. */
async function readHeaders(handle) {
  const dos = await readAt(handle, 0, 64);
  if (dos.readUInt16LE(0) !== 0x5a4d) throw new Error('not a program file'); // MZ
  const pe = dos.readUInt32LE(0x3c);

  const coff = await readAt(handle, pe, 24);
  if (coff.readUInt32LE(0) !== 0x4550) throw new Error('not a program file'); // PE\0\0
  const sectionCount = coff.readUInt16LE(6);
  const optionalSize = coff.readUInt16LE(20);
  if (sectionCount > 96 || optionalSize < 120) throw new Error('unusual headers');

  const optional = await readAt(handle, pe + 24, optionalSize);
  const plus = optional.readUInt16LE(0) === 0x20b; // 64-bit layout
  const directory = (index) => {
    const at = (plus ? 112 : 96) + index * 8;
    return at + 8 <= optional.length
      ? { address: optional.readUInt32LE(at), size: optional.readUInt32LE(at + 4) }
      : { address: 0, size: 0 };
  };

  const table = await readAt(handle, pe + 24 + optionalSize, sectionCount * 40);
  const sections = [];
  for (let i = 0; i < sectionCount; i += 1) {
    const at = i * 40;
    sections.push({
      name: table.toString('latin1', at, at + 8).replace(/\0+$/, ''),
      start: table.readUInt32LE(at + 12),
      size: Math.max(table.readUInt32LE(at + 8), table.readUInt32LE(at + 16)),
      file: table.readUInt32LE(at + 20),
      fileEnd: table.readUInt32LE(at + 20) + table.readUInt32LE(at + 16),
    });
  }

  return {
    bits: plus ? 64 : 32,
    sections,
    resources: directory(2),
    // Unlike the others, this one is a plain file offset.
    signature: directory(4),
  };
}

/** Finds the resource section. Returns null when the file has none. */
async function openResources(handle, headers = null) {
  const { sections, resources } = headers || (await readHeaders(handle));
  if (!resources.address) return null;

  const toFile = (address) => {
    const home = sections.find((s) => address >= s.start && address < s.start + s.size);
    if (!home) throw new Error('address outside the file');
    return address - home.start + home.file;
  };
  return { base: toFile(resources.address), toFile };
}

/** One level of the resource tree: [{ id, offset, branch }]. */
async function readDirectory(handle, base, offset) {
  const head = await readAt(handle, base + offset, 16);
  const count = head.readUInt16LE(12) + head.readUInt16LE(14);
  if (count === 0 || count > 4096) return [];
  const list = await readAt(handle, base + offset + 16, count * 8);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const target = list.readUInt32LE(i * 8 + 4);
    entries.push({
      id: list.readUInt32LE(i * 8),
      offset: target % SUBDIRECTORY,
      branch: target >= SUBDIRECTORY,
    });
  }
  return entries;
}

/** Follows the first branch down to the data (the levels are name → language). */
async function readData(handle, resources, entry, limit) {
  let node = entry;
  for (let depth = 0; node?.branch && depth < 3; depth += 1) {
    [node] = await readDirectory(handle, resources.base, node.offset);
  }
  if (!node || node.branch) return null;
  const leaf = await readAt(handle, resources.base + node.offset, 16);
  const size = leaf.readUInt32LE(4);
  if (size === 0 || size > limit) return null;
  return readAt(handle, resources.toFile(leaf.readUInt32LE(0)), size);
}

const VERSION_KEYS = [
  'FileDescription', 'ProductName', 'CompanyName', 'InternalName', 'OriginalFilename', 'Comments', 'FileVersion',
  'ISInternalDescription', // only InstallShield writes this one
];

/** The strings Explorer shows under Properties ▸ Details. */
function readVersionStrings(data) {
  const text = data.toString('utf16le');
  const out = {};
  for (const key of VERSION_KEYS) {
    const at = text.indexOf(`${key}\0`);
    if (at < 0) continue;
    let from = at + key.length + 1;
    from += from % 2; // values start on a 4-byte boundary
    const end = text.indexOf('\0', from);
    const value = text.slice(from, end < 0 ? undefined : end).trim();
    if (value) out[key] = value;
  }
  return out;
}

/** What the program tells Windows about itself, and the rights it asks for. */
function readManifest(data) {
  const text = data.toString('utf8');
  const pick = (pattern) => pattern.exec(text)?.[1].trim() || '';
  return {
    name: pick(/<(?:\w+:)?assemblyIdentity\b[^>]*?\bname\s*=\s*["']([^"']*)/i),
    description: pick(/<(?:\w+:)?description>([^<]*)/i),
    level: pick(/<(?:\w+:)?requestedExecutionLevel\b[^>]*?\blevel\s*=\s*["']([^"']*)/i),
  };
}

/**
 * Everything that helps to recognise a program, or null when the file is not a
 * Windows program at all.
 *
 * @returns {Promise<null | {
 *   bits: 32|64, size: number, sections: string[],
 *   manifest: { name: string, description: string, level: string },
 *   version: Record<string, string>,
 *   overlay: { size: number, head: Buffer, tail: Buffer },
 * }>}
 */
async function describeProgram(filePath) {
  let handle;
  try {
    handle = await fsp.open(filePath, 'r');
    const { size } = await handle.stat();
    const headers = await readHeaders(handle);

    let manifest = { name: '', description: '', level: '' };
    let version = {};
    try {
      const resources = await openResources(handle, headers);
      const types = resources ? await readDirectory(handle, resources.base, 0) : [];
      const load = async (id) => {
        const entry = types.find((type) => type.id === id && type.branch);
        return entry ? readData(handle, resources, entry, MAX_TEXT) : null;
      };
      const [versionData, manifestData] = [await load(RT_VERSION), await load(RT_MANIFEST)];
      if (versionData) version = readVersionStrings(versionData);
      if (manifestData) manifest = readManifest(manifestData);
    } catch {
      /* damaged or packed resources: the rest is still worth having */
    }

    const start = Math.min(size, Math.max(0, ...headers.sections.map((s) => s.fileEnd)));
    const signed = headers.signature.address;
    const end = signed >= start && signed < size ? signed : size;
    const length = end - start;
    const head = await readAt(handle, start, Math.min(HEAD, length));
    const tail = await readAt(handle, end - Math.min(TAIL, length), Math.min(TAIL, length));

    return {
      bits: headers.bits,
      size,
      sections: headers.sections.map((s) => s.name),
      manifest,
      version,
      overlay: { size: length, head, tail },
    };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * Does the program itself — not its resources, not its payload — contain this
 * text? For the few setups that say what they are nowhere else.
 */
async function programContains(filePath, text) {
  let handle;
  try {
    handle = await fsp.open(filePath, 'r');
    const { sections } = await readHeaders(handle);
    const wanted = [Buffer.from(text, 'latin1'), Buffer.from(text, 'utf16le')];
    let left = BODY;
    for (const section of sections) {
      const length = Math.min(left, section.fileEnd - section.file);
      if (section.name === '.rsrc' || length <= 0) continue;
      left -= length;
      const body = Buffer.alloc(length);
      const { bytesRead } = await handle.read(body, 0, length, section.file);
      if (wanted.some((bytes) => body.subarray(0, bytesRead).includes(bytes))) return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

module.exports = { openResources, readDirectory, readData, describeProgram, programContains };

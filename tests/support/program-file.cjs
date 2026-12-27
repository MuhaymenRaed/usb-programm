/**
 * Builds small Windows program files in memory, for tests that recognise setups.
 *
 * Real headers, a real resource tree and a real overlay — nothing in it can
 * run, but everything that reads a program file finds what it expects. It keeps
 * other people's installers out of the repository.
 */
const RT_VERSION = 16;
const RT_MANIFEST = 24;
const ALIGN = 512;

const pad = (buffer, to) => {
  const rest = buffer.length % to;
  return rest === 0 ? buffer : Buffer.concat([buffer, Buffer.alloc(to - rest)]);
};

const wide = (text) => Buffer.from(`${text}\0`, 'utf16le');

/** VS_VERSIONINFO → StringFileInfo → StringTable → the strings themselves. */
function versionResource(strings) {
  const block = (key, value, children, isText) => {
    const head = Buffer.alloc(6);
    const body = pad(Buffer.concat([head, wide(key)]), 4);
    const parts = [body, value];
    let out = pad(Buffer.concat(parts), 4);
    for (const child of children) out = pad(Buffer.concat([out, child]), 4);
    out.writeUInt16LE(out.length, 0);
    out.writeUInt16LE(isText ? value.length / 2 : value.length, 2);
    out.writeUInt16LE(isText ? 1 : 0, 4);
    return out;
  };
  const none = Buffer.alloc(0);
  const entries = Object.entries(strings).map(([key, value]) => block(key, wide(value), [], true));
  const table = block('040904b0', none, entries, true);
  const info = block('StringFileInfo', none, [table], true);
  return block('VS_VERSION_INFO', Buffer.alloc(52), [info], false);
}

function manifestResource({ name = 'Example', description = '', level }) {
  const trust = level
    ? `<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="${level}" uiAccess="false"/></requestedPrivileges></security></trustInfo>`
    : '';
  return Buffer.from(
    `<?xml version="1.0"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><assemblyIdentity version="1.0.0.0" name="${name}" type="win32"/><description>${description}</description>${trust}</assembly>`,
  );
}

/** type → name → language → data, one of each. */
function resourceSection(resources, rva) {
  const count = resources.length;
  const rootSize = 16 + count * 8;
  const branch = 24; // a directory holding one entry
  const leavesAt = rootSize + count * branch * 2;
  const directory = (entries) => {
    const out = Buffer.alloc(16 + entries.length * 8);
    out.writeUInt16LE(entries.length, 14);
    entries.forEach(({ id, offset, sub }, i) => {
      out.writeUInt32LE(id, 16 + i * 8);
      out.writeUInt32LE((offset + (sub ? 0x80000000 : 0)) >>> 0, 20 + i * 8);
    });
    return out;
  };

  const parts = [directory(resources.map((r, i) => ({ id: r.type, offset: rootSize + i * branch * 2, sub: true })))];
  resources.forEach((_, i) => {
    const names = rootSize + i * branch * 2;
    parts.push(directory([{ id: 1, offset: names + branch, sub: true }]));
    parts.push(directory([{ id: 1033, offset: leavesAt + i * 16, sub: false }]));
  });

  let dataAt = leavesAt + count * 16;
  const leaves = [];
  const blobs = [];
  for (const { data } of resources) {
    const leaf = Buffer.alloc(16);
    leaf.writeUInt32LE(rva + dataAt, 0);
    leaf.writeUInt32LE(data.length, 4);
    leaves.push(leaf);
    const blob = pad(data, 4);
    blobs.push(blob);
    dataAt += blob.length;
  }
  return Buffer.concat([...parts, ...leaves, ...blobs]);
}

/**
 * @param {object}   options
 * @param {string[]} [options.sections]  names besides `.rsrc`
 * @param {object}   [options.manifest]  { name, description, level }
 * @param {object}   [options.version]   { FileDescription, ProductName, … }
 * @param {Buffer}   [options.code]      what the first section holds
 * @param {Buffer}   [options.overlay]   what follows the program itself
 * @param {number}   [options.signature] bytes of (pretend) signature at the end
 * @param {number}   [options.bits]      32 or 64
 */
function programFile({
  sections = ['.text'], manifest, version, code = Buffer.alloc(16), overlay = Buffer.alloc(0), signature = 0, bits = 32,
} = {}) {
  const resources = [
    ...(version ? [{ type: RT_VERSION, data: versionResource(version) }] : []),
    ...(manifest ? [{ type: RT_MANIFEST, data: manifestResource(manifest) }] : []),
  ];

  const list = sections.map((name, i) => ({ name, data: i === 0 ? code : Buffer.alloc(16) }));
  let rva = 0x1000;
  for (const section of list) {
    section.rva = rva;
    rva += Math.ceil(Math.max(section.data.length, 1) / 0x1000) * 0x1000;
  }
  if (resources.length > 0) {
    const data = resourceSection(resources, rva);
    list.push({ name: '.rsrc', data, rva });
  }

  const optionalSize = bits === 64 ? 240 : 224;
  const headerSize = Math.ceil((64 + 24 + optionalSize + list.length * 40) / ALIGN) * ALIGN;
  let at = headerSize;
  for (const section of list) {
    section.raw = pad(section.data, ALIGN);
    section.at = at;
    at += section.raw.length;
  }

  const header = Buffer.alloc(headerSize);
  header.write('MZ', 0, 'latin1');
  header.writeUInt32LE(64, 0x3c);
  header.write('PE\0\0', 64, 'latin1');
  header.writeUInt16LE(bits === 64 ? 0x8664 : 0x14c, 68);
  header.writeUInt16LE(list.length, 70);
  header.writeUInt16LE(optionalSize, 84);
  const optional = 88;
  header.writeUInt16LE(bits === 64 ? 0x20b : 0x10b, optional);
  header.writeUInt16LE(2, optional + 68); // a windowed program
  const directories = optional + (bits === 64 ? 112 : 96);
  const rsrc = list.find((s) => s.name === '.rsrc');
  if (rsrc) {
    header.writeUInt32LE(rsrc.rva, directories + 16);
    header.writeUInt32LE(rsrc.data.length, directories + 20);
  }
  if (signature > 0) {
    header.writeUInt32LE(at + overlay.length, directories + 32);
    header.writeUInt32LE(signature, directories + 36);
  }
  list.forEach((section, i) => {
    const entry = optional + optionalSize + i * 40;
    header.write(section.name, entry, 8, 'latin1');
    header.writeUInt32LE(section.data.length, entry + 8);
    header.writeUInt32LE(section.rva, entry + 12);
    header.writeUInt32LE(section.raw.length, entry + 16);
    header.writeUInt32LE(section.at, entry + 20);
  });

  return Buffer.concat([header, ...list.map((s) => s.raw), overlay, Buffer.alloc(signature, 0x5a)]);
}

module.exports = { programFile };

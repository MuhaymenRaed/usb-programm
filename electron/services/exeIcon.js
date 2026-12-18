const fsp = require('fs/promises');

/**
 * Takes the original icon out of a Windows program file.
 * ─────────────────────────────────────────────────────────────────────────────
 * Asking Windows for a program's icon (`app.getFileIcon`) returns the 32 or
 * 48 px version, which is fine in a list and a blur when programs are shown as
 * large icons. The sharp 256 px original is inside the .exe itself, in its
 * resource section, so it is read from there.
 *
 * Only a few kilobytes are read, at the offsets the headers point to — never
 * the whole file — so a 900 MB setup is as quick as a small one. Nothing is
 * executed, and every offset is checked: these files come from anywhere.
 *
 * Layout being followed (Microsoft PE/COFF specification):
 *   DOS header → PE header → data directory 2 → resource tree
 *   → RT_GROUP_ICON (which sizes exist) → RT_ICON (the pictures)
 */

const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const SUBDIRECTORY = 0x80000000;
const MAX_ICON_BYTES = 4 * 1024 * 1024;

async function readAt(handle, position, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead < length) throw new Error('short read');
  return buffer;
}

/** Finds the resource section. Returns null when the file has none. */
async function openResources(handle) {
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
  const entry = (plus ? 112 : 96) + 2 * 8;
  if (entry + 8 > optional.length) return null;
  const rva = optional.readUInt32LE(entry);
  if (!rva) return null;

  const table = await readAt(handle, pe + 24 + optionalSize, sectionCount * 40);
  const sections = [];
  for (let i = 0; i < sectionCount; i += 1) {
    const at = i * 40;
    sections.push({
      start: table.readUInt32LE(at + 12),
      size: Math.max(table.readUInt32LE(at + 8), table.readUInt32LE(at + 16)),
      file: table.readUInt32LE(at + 20),
    });
  }
  const toFile = (address) => {
    const home = sections.find((s) => address >= s.start && address < s.start + s.size);
    if (!home) throw new Error('address outside the file');
    return address - home.start + home.file;
  };
  return { base: toFile(rva), toFile };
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
async function readData(handle, resources, entry) {
  let node = entry;
  for (let depth = 0; node?.branch && depth < 3; depth += 1) {
    [node] = await readDirectory(handle, resources.base, node.offset);
  }
  if (!node || node.branch) return null;
  const leaf = await readAt(handle, resources.base + node.offset, 16);
  const size = leaf.readUInt32LE(4);
  if (size === 0 || size > MAX_ICON_BYTES) return null;
  return readAt(handle, resources.toFile(leaf.readUInt32LE(0)), size);
}

/** Largest first, up to `wanted`; among equals the one with most colours. */
function chooseSize(group, wanted) {
  const count = group.readUInt16LE(4);
  const options = [];
  for (let i = 0; i < count && 6 + i * 14 + 14 <= group.length; i += 1) {
    const at = 6 + i * 14;
    options.push({ width: group[at] || 256, bits: group.readUInt16LE(at + 6), id: group.readUInt16LE(at + 12) });
  }
  const enough = options.filter((o) => o.width >= wanted);
  // The smallest one that is big enough; failing that, the biggest there is.
  return enough.length > 0
    ? enough.sort((a, b) => a.width - b.width || b.bits - a.bits)[0]
    : options.sort((a, b) => b.width - a.width || b.bits - a.bits)[0] || null;
}

/**
 * Decodes the classic bitmap form of an icon (a DIB with a 1-bit mask) into
 * the premultiplied BGRA that Electron's nativeImage expects.
 */
function decodeBitmap(data) {
  const header = data.readUInt32LE(0);
  const width = data.readInt32LE(4);
  const height = data.readInt32LE(8) / 2; // colour rows, then as many mask rows
  const bits = data.readUInt16LE(14);
  if (data.readUInt32LE(16) !== 0 || width < 1 || width > 512 || height < 1 || height > 512) return null;
  if (![1, 4, 8, 24, 32].includes(bits)) return null;

  const paletteSize = bits <= 8 ? data.readUInt32LE(32) || 2 ** bits : 0;
  const palette = header;
  const pixels = palette + paletteSize * 4;
  const rowBytes = Math.ceil((width * bits) / 32) * 4;
  const mask = pixels + rowBytes * height;
  const maskRow = Math.ceil(width / 32) * 4;
  if (mask > data.length) return null;
  const hasMask = mask + maskRow * height <= data.length;

  const out = Buffer.alloc(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y += 1) {
    const row = pixels + (height - 1 - y) * rowBytes; // stored bottom-up
    const maskAt = mask + (height - 1 - y) * maskRow;
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      let from;
      if (bits === 32) from = row + x * 4;
      else if (bits === 24) from = row + x * 3;
      else {
        const byte = data[row + ((x * bits) >> 3)];
        const index = bits === 8 ? byte
          : bits === 4 ? (x & 1 ? byte & 15 : byte >> 4)
          : (byte >> (7 - (x & 7))) & 1;
        from = palette + index * 4;
      }
      out[to] = data[from];
      out[to + 1] = data[from + 1];
      out[to + 2] = data[from + 2];
      const hidden = hasMask && (data[maskAt + (x >> 3)] >> (7 - (x & 7))) & 1;
      out[to + 3] = bits === 32 ? data[from + 3] : hidden ? 0 : 255;
      if (bits === 32 && out[to + 3] > 0) anyAlpha = true;
    }
  }

  // Some old 32-bit icons leave alpha at zero and rely on the mask alone.
  if (bits === 32 && !anyAlpha) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = mask + (height - 1 - y) * maskRow + (x >> 3);
        const hidden = hasMask && (data[at] >> (7 - (x & 7))) & 1;
        out[(y * width + x) * 4 + 3] = hidden ? 0 : 255;
      }
    }
  }

  for (let i = 0; i < out.length; i += 4) {
    const alpha = out[i + 3] / 255;
    out[i] = Math.round(out[i] * alpha);
    out[i + 1] = Math.round(out[i + 1] * alpha);
    out[i + 2] = Math.round(out[i + 2] * alpha);
  }
  return { bitmap: out, width, height };
}

/**
 * @param {string} filePath  an .exe (or anything else in PE format)
 * @param {number} wanted    the size it will be drawn at, in real pixels
 * @returns {Promise<{ png: Buffer } | { bitmap: Buffer, width: number, height: number } | { none: true } | null>}
 *   `none` — a proper program that carries no icon at all.
 *   null   — could not be read this way; the caller should ask Windows.
 */
async function readExeIcon(filePath, wanted = 160) {
  let handle;
  try {
    handle = await fsp.open(filePath, 'r');
    const resources = await openResources(handle);
    if (!resources) return { none: true };

    const types = await readDirectory(handle, resources.base, 0);
    const groups = types.find((entry) => entry.id === RT_GROUP_ICON && entry.branch);
    const icons = types.find((entry) => entry.id === RT_ICON && entry.branch);
    if (!groups || !icons) return { none: true };

    // The first group is the one Windows itself shows for the file.
    const [first] = await readDirectory(handle, resources.base, groups.offset);
    const group = await readData(handle, resources, first);
    const choice = group && group.length >= 20 ? chooseSize(group, wanted) : null;
    if (!choice) return null;
    if (choice.width < 16) return { none: true }; // a 1×1 placeholder, not a picture

    const pictures = await readDirectory(handle, resources.base, icons.offset);
    const data = await readData(handle, resources, pictures.find((entry) => entry.id === choice.id));
    if (!data) return null;

    if (data.readUInt32BE(0) === 0x89504e47) return { png: data };
    return decodeBitmap(data);
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

module.exports = { readExeIcon };

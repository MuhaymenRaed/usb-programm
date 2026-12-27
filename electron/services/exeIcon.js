const fsp = require('fs/promises');

const { openResources, readDirectory, readData } = require('./programFile');

/**
 * Takes the original icon out of a Windows program file.
 * ─────────────────────────────────────────────────────────────────────────────
 * Asking Windows for a program's icon (`app.getFileIcon`) returns the 32 or
 * 48 px version, which is fine in a list and a blur when programs are shown as
 * large icons. The sharp 256 px original is inside the .exe itself, in its
 * resource section, so it is read from there.
 *
 * programFile.js knows the way there; from the resource tree on it is
 *   RT_GROUP_ICON (which sizes exist) → RT_ICON (the pictures)
 */

const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const MAX_ICON_BYTES = 4 * 1024 * 1024;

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
    const group = await readData(handle, resources, first, MAX_ICON_BYTES);
    const choice = group && group.length >= 20 ? chooseSize(group, wanted) : null;
    if (!choice) return null;
    if (choice.width < 16) return { none: true }; // a 1×1 placeholder, not a picture

    const pictures = await readDirectory(handle, resources.base, icons.offset);
    const data = await readData(handle, resources, pictures.find((entry) => entry.id === choice.id), MAX_ICON_BYTES);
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

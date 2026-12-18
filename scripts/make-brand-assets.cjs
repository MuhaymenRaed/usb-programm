/**
 * Generates every brand asset from ONE source image: build/brand/sajad-tech.png.
 *
 *   npm run brand
 *
 * Outputs
 *   public/icon.ico             window, taskbar, shortcuts, installer (16–256 px)
 *   public/icon.png             256 px — notifications and non-Windows platforms
 *   src/assets/brand-mark.webp  192 px — the mark drawn inside the interface
 *   build/installerSidebar.bmp  164×314 — welcome/finish pages of the setup
 *   build/installerHeader.bmp   150×57  — header of the inner setup pages
 *
 * Why Electron and not an image library: this project already ships Chromium,
 * whose canvas resamples well, anti-aliases the circular crop, shapes Arabic
 * text correctly and encodes WebP with alpha. No extra dependency, and the
 * script runs on any machine that can run the app.
 *
 * The source is a round portrait inside a gold ring on a cream square. The ring
 * is found by scanning for its gold pixels, so a re-exported or re-sized source
 * still crops exactly on the ring and the cream corners become transparent.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'build', 'brand', 'sajad-tech.png');
const FONT_AR = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'ibm-plex-sans-arabic',
  'files',
  'ibm-plex-sans-arabic-arabic-700-normal.woff2',
);

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];

/* ── Encoders (pure Node) ──────────────────────────────────────────── */

/** 24-bit bottom-up BMP — the format NSIS's Modern UI loads. */
function encodeBmp24(rgba, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const buf = Buffer.alloc(54 + pixelBytes);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(54 + pixelBytes, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(0, 30);
  buf.writeUInt32LE(pixelBytes, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y += 1) {
    const src = (height - 1 - y) * width * 4;
    const dst = 54 + y * rowSize;
    for (let x = 0; x < width; x += 1) {
      buf[dst + x * 3] = rgba[src + x * 4 + 2];
      buf[dst + x * 3 + 1] = rgba[src + x * 4 + 1];
      buf[dst + x * 3 + 2] = rgba[src + x * 4];
    }
  }
  return buf;
}

/**
 * One ICO image as a classic 32-bit DIB (XOR BGRA + 1-bit AND mask).
 *
 * Sizes up to 64 px are stored this way rather than as PNG: every consumer of
 * an .ico — the shell, rcedit, NSIS, the taskbar on Windows 10 — reads a DIB,
 * while PNG entries are only guaranteed for the 256 px slot.
 */
function encodeIcoDib(rgba, size) {
  const xorRow = size * 4;
  const andRow = Math.ceil(size / 32) * 4;
  const buf = Buffer.alloc(40 + xorRow * size + andRow * size);
  buf.writeUInt32LE(40, 0);
  buf.writeInt32LE(size, 4);
  buf.writeInt32LE(size * 2, 8);
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(xorRow * size + andRow * size, 20);
  for (let y = 0; y < size; y += 1) {
    const src = (size - 1 - y) * size * 4;
    const dst = 40 + y * xorRow;
    const mask = 40 + xorRow * size + y * andRow;
    for (let x = 0; x < size; x += 1) {
      const a = rgba[src + x * 4 + 3];
      buf[dst + x * 4] = rgba[src + x * 4 + 2];
      buf[dst + x * 4 + 1] = rgba[src + x * 4 + 1];
      buf[dst + x * 4 + 2] = rgba[src + x * 4];
      buf[dst + x * 4 + 3] = a;
      if (a < 128) buf[mask + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return buf;
}

function encodeIco(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt8(0, at + 2);
    header.writeUInt8(0, at + 3);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

const fromDataUrl = (url) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

/* ── Renderer work (Chromium canvas) ───────────────────────────────── */

const RENDER = String.raw`
async ({ src, fontAr, icoSizes }) => {
  const img = new Image();
  img.src = src;
  await img.decode();

  if (fontAr) {
    const face = new FontFace('BrandArabic', Uint8Array.from(atob(fontAr), (c) => c.charCodeAt(0)), { weight: '700' });
    document.fonts.add(await face.load());
  }

  const canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return [c, ctx];
  };

  // ── Find the gold ring ───────────────────────────────────────────
  const [full, fctx] = canvas(img.naturalWidth, img.naturalHeight);
  fctx.drawImage(img, 0, 0);
  const { data, width, height } = fctx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);
  const gold = (x, y) => {
    const i = (y * width + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return r > 150 && g > 105 && r - b > 85 && r >= g;
  };
  const scanRow = (y, from, to, step) => { for (let x = from; x !== to; x += step) if (gold(x, y)) return x; return -1; };
  const scanCol = (x, from, to, step) => { for (let y = from; y !== to; y += step) if (gold(x, y)) return y; return -1; };
  const cy0 = Math.round(height / 2);
  const cx0 = Math.round(width / 2);
  const left = scanRow(cy0, 0, width, 1);
  const right = scanRow(cy0, width - 1, -1, -1);
  const top = scanCol(cx0, 0, height, 1);
  const bottom = scanCol(cx0, height - 1, -1, -1);
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  // Average of both axes, pulled in half a pixel so no cream survives the AA.
  const r = ((right - left) + (bottom - top)) / 4 - 0.5;

  // ── Master: the ring and everything inside it, transparent outside ──
  const MASTER = 1024;
  const [master, mctx] = canvas(MASTER, MASTER);
  const scale = MASTER / (r * 2);
  mctx.drawImage(img, cx - r, cy - r, r * 2, r * 2, 0, 0, MASTER, MASTER);
  mctx.globalCompositeOperation = 'destination-in';
  mctx.beginPath();
  mctx.arc(MASTER / 2, MASTER / 2, MASTER / 2, 0, Math.PI * 2);
  mctx.fill();
  mctx.globalCompositeOperation = 'source-over';

  // Halving steps keep small sizes sharp instead of aliased.
  const pyramid = [master];
  while (pyramid[pyramid.length - 1].width > 16) {
    const prev = pyramid[pyramid.length - 1];
    const [next, nctx] = canvas(prev.width / 2, prev.height / 2);
    nctx.drawImage(prev, 0, 0, next.width, next.height);
    pyramid.push(next);
  }
  const at = (size) => {
    const source = pyramid.filter((c) => c.width >= size).pop();
    const [out, octx] = canvas(size, size);
    octx.drawImage(source, 0, 0, size, size);
    // The photo's own ring is under a pixel wide below ~96 px, so the round
    // silhouette would dissolve into the taskbar. Re-draw it at a width the
    // eye can still read as gold.
    if (size <= 96) {
      const w = Math.max(1, size / 22);
      const g = octx.createLinearGradient(0, 0, size, size);
      g.addColorStop(0, '#f3d98f');
      g.addColorStop(0.5, '#c99a3e');
      g.addColorStop(1, '#e8c26c');
      octx.strokeStyle = g;
      octx.lineWidth = w;
      octx.beginPath();
      octx.arc(size / 2, size / 2, size / 2 - w / 2, 0, Math.PI * 2);
      octx.stroke();
    }
    return out;
  };

  const ico = icoSizes.map((size) => {
    const c = at(size);
    const rgba = c.getContext('2d').getImageData(0, 0, size, size).data;
    let bin = '';
    for (let i = 0; i < rgba.length; i += 1) bin += String.fromCharCode(rgba[i]);
    return { size, png: c.toDataURL('image/png'), rgba: btoa(bin) };
  });

  const png256 = at(256).toDataURL('image/png');
  const markWebp = at(192).toDataURL('image/webp', 0.9);

  const rgbaOf = (c) => {
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let bin = '';
    for (let i = 0; i < px.length; i += 1) bin += String.fromCharCode(px[i]);
    return btoa(bin);
  };

  // ── Setup wizard: welcome/finish sidebar ─────────────────────────
  const [side, s] = canvas(164, 314);
  const bg = s.createLinearGradient(0, 0, 0, 314);
  bg.addColorStop(0, '#1d1b20');
  bg.addColorStop(1, '#121114');
  s.fillStyle = bg;
  s.fillRect(0, 0, 164, 314);
  const glow = s.createRadialGradient(82, 112, 10, 82, 112, 110);
  glow.addColorStop(0, 'rgba(216,180,106,0.22)');
  glow.addColorStop(1, 'rgba(216,180,106,0)');
  s.fillStyle = glow;
  s.fillRect(0, 0, 164, 314);
  s.drawImage(at(112), 26, 56, 112, 112);
  s.textAlign = 'center';
  s.direction = 'rtl';
  s.fillStyle = '#e2c27e';
  s.font = '700 25px BrandArabic, "Segoe UI", Tahoma, sans-serif';
  s.fillText('سجاد تيك', 82, 212);
  s.direction = 'ltr';
  s.fillStyle = '#f3efe9';
  s.font = '600 13px "Segoe UI Variable Display", "Segoe UI", sans-serif';
  s.fillText('Sajad Tech', 82, 236);
  s.fillStyle = 'rgba(216,180,106,0.55)';
  s.fillRect(66, 252, 32, 1);

  // ── Setup wizard: inner-page header (sits on a white band) ───────
  const [head, h] = canvas(150, 57);
  h.fillStyle = '#ffffff';
  h.fillRect(0, 0, 150, 57);
  h.drawImage(at(44), 150 - 44 - 6, 6, 44, 44);
  h.textAlign = 'right';
  h.direction = 'rtl';
  h.fillStyle = '#94701f';
  h.font = '700 15px BrandArabic, "Segoe UI", Tahoma, sans-serif';
  h.fillText('سجاد تيك', 150 - 44 - 14, 26);
  h.direction = 'ltr';
  h.fillStyle = '#1d1a16';
  h.font = '600 11.5px "Segoe UI Variable Display", "Segoe UI", sans-serif';
  h.fillText('Sajad Tech', 150 - 44 - 14, 42);

  return {
    ring: { cx, cy, r, scale },
    ico,
    png256,
    sidebarPng: side.toDataURL('image/png'),
    headerPng: head.toDataURL('image/png'),
    markWebp,
    sidebar: rgbaOf(side),
    header: rgbaOf(head),
  };
}
`;

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false, width: 400, height: 400 });
    await win.loadURL('about:blank');

    const src = `data:image/png;base64,${fs.readFileSync(SOURCE).toString('base64')}`;
    const fontAr = fs.existsSync(FONT_AR) ? fs.readFileSync(FONT_AR).toString('base64') : null;
    if (!fontAr) console.warn('[brand] IBM Plex Sans Arabic not installed — installer art falls back to Segoe UI.');

    const out = await win.webContents.executeJavaScript(
      `(${RENDER})(${JSON.stringify({ src, fontAr, icoSizes: ICO_SIZES })})`,
    );

    const { cx, cy, r } = out.ring;
    console.log(`[brand] ring at (${cx.toFixed(1)}, ${cy.toFixed(1)}), radius ${r.toFixed(1)} px`);

    const icoImages = out.ico.map(({ size, png, rgba }) => ({
      size,
      data: size >= 128 ? fromDataUrl(png) : encodeIcoDib(Buffer.from(rgba, 'base64'), size),
    }));

    const write = (rel, bytes) => {
      const file = path.join(ROOT, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
      console.log(`[brand] ${rel.padEnd(28)} ${(bytes.length / 1024).toFixed(1)} KB`);
    };

    write('public/icon.ico', encodeIco(icoImages));
    write('public/icon.png', fromDataUrl(out.png256));
    write('src/assets/brand-mark.webp', fromDataUrl(out.markWebp));
    write('build/installerSidebar.bmp', encodeBmp24(Buffer.from(out.sidebar, 'base64'), 164, 314));
    write('build/installerHeader.bmp', encodeBmp24(Buffer.from(out.header, 'base64'), 150, 57));

    // Optional: PNG copies of the setup art, for checking it without building.
    const preview = process.env.BRAND_PREVIEW_DIR;
    if (preview) {
      fs.mkdirSync(preview, { recursive: true });
      fs.writeFileSync(path.join(preview, 'installerSidebar.png'), fromDataUrl(out.sidebarPng));
      fs.writeFileSync(path.join(preview, 'installerHeader.png'), fromDataUrl(out.headerPng));
      console.log('[brand] previews in', preview);
    }
  } catch (err) {
    console.error('[brand] failed:', err);
    process.exitCode = 1;
  }
  app.quit();
});

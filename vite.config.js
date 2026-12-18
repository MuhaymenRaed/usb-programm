import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

/**
 * The brand mark, inlined as a data URL.
 *
 * The portrait in the UI has to be the *same image* Windows shows on the
 * taskbar. Both come from build/brand/sajad-tech.png through
 * scripts/make-brand-assets.cjs (`npm run brand`); this is its 192 px WebP
 * cut — sharp at 2x for the largest place it is drawn (the About page), and
 * about a tenth of the size of the PNG icon, which matters because it lives
 * inside the JavaScript bundle.
 *
 * A data URL rather than a `<img src="./…">` for one hard reason: the packaged
 * app is served from `file://`, where the page's origin is opaque, so the
 * `img-src 'self'` in the CSP cannot be relied on to match a sibling file.
 * `data:` is explicitly allowed, is guaranteed to resolve, and costs no request.
 */
const appIconDataUrl = (() => {
  const file = fileURLToPath(new URL('./src/assets/brand-mark.webp', import.meta.url));
  return `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
})();

/** The day the bundle was built — shown in Settings, never typed by hand. */
const buildDate = new Date().toISOString().slice(0, 10);

/**
 * Ships only the woff2 of the Tabler icon font.
 *
 * The stock stylesheet lists eot, woff, ttf and woff2 for browsers we will
 * never meet — Electron is Chromium, which has supported woff2 for a decade.
 * Rewriting the @font-face to a single source drops ~5.4 MB from the build,
 * which is 5.4 MB less to copy onto every USB stick and to read at startup.
 */
function tablerWoff2Only() {
  return {
    name: 'tabler-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('tabler-icons') || !id.includes('.css')) return null;
      return code.replace(/@font-face\{([^}]*)\}/, (match, body) => {
        const withoutSrc = body.replace(/src:[^;]*;?/g, '');
        return `@font-face{${withoutSrc}src:url("./fonts/tabler-icons.woff2") format("woff2")}`;
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tablerWoff2Only()],
  // package.json is the single source of truth for the version; inlining it
  // keeps the About and Settings pages from drifting out of sync with the
  // installer filename.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_ICON__: JSON.stringify(appIconDataUrl),
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  base: './',
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Electron ships its own Chromium, so there is no old browser to support.
    // Targeting it directly skips every legacy transform and shrinks the
    // bundle — which matters when the whole app rides on a USB stick.
    target: 'chrome120',
    cssTarget: 'chrome120',
    sourcemap: false,
    reportCompressedSize: false,
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        // React changes far less often than app code; splitting it keeps the
        // app chunk small and rebuild diffs readable. Vite 8 bundles with
        // rolldown, which only accepts the function form here.
        manualChunks: (id) => (id.includes('node_modules/react') ? 'react' : undefined),
      },
    },
  },
});

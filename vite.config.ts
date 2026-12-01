import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';
import { fillLanding } from './scripts/landing';

const base = process.env.BASE_PATH ?? '/';
// GitHub Actions sets GITHUB_REPOSITORY, so a fork's build links to the fork.
const repo = process.env.VITE_REPO ?? process.env.GITHUB_REPOSITORY ?? null;
if (repo) process.env.VITE_REPO = repo;

/** Static landing page: numbers, board and icons are written into index.html before Vite reads it. */
const landing = (): Plugin => ({
  name: 'oa-landing',
  transformIndexHtml: { order: 'pre', handler: (html, ctx) => (ctx.path === '/index.html' ? fillLanding(html, { repo }) : html) },
});

/** Strict CSP, injected at build only so Vite's dev client keeps working. */
function csp(): Plugin {
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "manifest-src 'self'",
    "worker-src 'self'",
    "connect-src 'self' https://api.github.com",
    "form-action 'self' https://github.com",
    "base-uri 'self'",
  ].join('; ');
  return {
    name: 'oa-csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig({
  base,
  plugins: [
    preact(),
    landing(),
    csp(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      outDir: 'dist/app',
      injectRegister: false,
      manifest: false,
      injectManifest: {
        globDirectory: 'dist',
        // App shell only: no landing page, no airport data (packs are saved by the download loop).
        globPatterns: ['app/**/*.{html,js,webmanifest,png,svg}', 'assets/**/*.{js,css,woff2,svg}'],
        globIgnores: ['**/landing-*', 'app/sw.js'],
        manifestTransforms: [(entries) => ({ manifest: entries.map((e) => ({ ...e, url: base + e.url })) })],
      },
      devOptions: { enabled: false },
    }),
  ],
  // A dedicated worker is controlled by the service worker whose scope matches its own URL, so it must live under /app/ to load offline.
  worker: { format: 'es', rollupOptions: { output: { entryFileNames: 'app/[name]-[hash].js', chunkFileNames: 'app/[name]-[hash].js' } } },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: { landing: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app/index.html') },
    },
  },
});

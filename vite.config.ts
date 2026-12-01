import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';

const base = process.env.BASE_PATH ?? '/';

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
        globPatterns: ['app/**/*.{html,webmanifest,png,svg}', 'assets/app-*.{js,css}', 'assets/shared-*.{js,css}', 'assets/*.worker-*.js', 'assets/*.woff2', 'assets/*.svg'],
        globIgnores: ['**/landing-*'],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: { landing: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app/index.html') },
    },
  },
});

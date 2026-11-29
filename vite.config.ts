import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

// ARTIFACT=1 builds one self-contained HTML file (fonts, CSS, JS, worker inlined),
// with no service worker, for hosting as a claude.ai artifact.
const artifact = !!process.env.ARTIFACT;

// GitHub Pages serves the app from /sketch/. Override with BASE=/ for other hosts.
const base = artifact ? './' : (process.env.BASE ?? '/sketch/');

export default defineConfig({
  base,
  plugins: artifact
    ? [solid(), viteSingleFile()]
    : [
    solid(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'sketch',
        short_name: 'sketch',
        description: 'A drawing machine.',
        theme_color: '#0D0C0A',
        background_color: '#0D0C0A',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
        navigateFallback: `${base}index.html`,
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false, outDir: artifact ? 'dist-artifact' : 'dist' },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);

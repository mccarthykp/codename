import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import relayEmoji from './EmojiBuild.mjs'

export default defineConfig({
  base: './',
  plugins: [
    tailwindcss(),
    relayEmoji(),
    {
      // Browsers can revalidate the tab icon after every dashboard route change.
      // Keep one source for both the adaptive favicon and the CSS logo masks.
      name: 'dashboard-favicon',
      apply: 'build',
      transformIndexHtml: {
        order: 'pre',
        handler(html, {path}) {
          if (path !== '/dashboard.html') return html
          const mark = readFileSync(new URL('./public/mark.svg', import.meta.url), 'base64')
          return html.replace('href="./mark.svg"', 'href="data:image/svg+xml;base64,' + mark + '"')
        },
      },
    },
  ],
  build: { rollupOptions: { input: ['index.html', 'dashboard.html', 'authorize.html'] } },
})

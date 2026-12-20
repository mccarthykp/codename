import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import relayEmoji from './EmojiBuild.mjs'

export default defineConfig(({mode}) => ({
  base: './',
  plugins: [
    tailwindcss(),
    mode !== 'design' && relayEmoji(),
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
  build: { rollupOptions: { input: mode === 'design' ? 'design-system/index.html' : ['index.html', 'dashboard.html', 'authorize.html'] } },
}))

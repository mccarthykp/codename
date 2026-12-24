import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { selectProfile } from './config/profiles'
import { workspaceModules } from './apps/web/build/modules'
import relayEmoji from './apps/web/build/relay-emoji'

const repo = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(repo, 'apps/web')
export default defineConfig(({mode}) => {
  const {features} = selectProfile(process.env.CODENAME_PROFILE, process.env.CODENAME_OMIT)
  return {
    root,
    envDir: repo,
    base: './',
    plugins: [
      workspaceModules(features),
      tailwindcss(),
      mode !== 'design' && {
        // Reuse the hashed file emitted by the theme, including on Pages subpaths.
        name: 'preload-geist',
        apply: 'build',
        transformIndexHtml(_, {bundle}) {
          const font = Object.values(bundle ?? {}).find(file => file.type === 'asset' &&
            file.names.includes('geist-latin-wght-normal.woff2'))
          if (!font) throw new Error('Missing primary font in build')
          return [{tag:'link', attrs:{rel:'preload', as:'font', type:'font/woff2',
            crossorigin:true, href:'./' + font.fileName}}]
        },
      },
      features.relay && mode !== 'design' && relayEmoji(),
      {
        name: 'dashboard-favicon',
        apply: 'build',
        transformIndexHtml: {
          order: 'pre',
          handler(html, {path}) {
            if (path !== '/dashboard.html') return html
            const mark = readFileSync(resolve(root, 'public/mark.svg'), 'base64')
            return html.replace('href="./mark.svg"', 'href="data:image/svg+xml;base64,' + mark + '"')
          },
        },
      },
    ],
    build: {
      outDir: resolve(repo, 'dist'),
      emptyOutDir: true,
      rollupOptions: {input: (mode === 'design' ? ['design-system/index.html'] : ['index.html','dashboard.html'])
        .map(entry => resolve(root, entry))},
    },
  }
})

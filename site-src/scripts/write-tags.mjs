// Reads Vite's manifest and writes the hashed glass tags into both pages.
// /assets/* is served immutable, so the file names must change with the build.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = resolve(here, '../../site/assets/glass')
const manifest = JSON.parse(readFileSync(join(out, '.vite/manifest.json'), 'utf8'))
const entry = manifest['src/glass.tsx']

if (!entry) {
  throw new Error('glass.tsx is missing from the Vite manifest')
}

const css = (entry.css ?? []).map((file) => `assets/glass/${file}`)
const js = `assets/glass/${entry.file}`

const pages = [
  { file: resolve(here, '../../site/index.html'), prefix: '' },
  { file: resolve(here, '../../site/id/index.html'), prefix: '../' },
]

for (const page of pages) {
  const html = readFileSync(page.file, 'utf8')
  const start = html.indexOf('<!-- glass:start -->')
  const end = html.indexOf('<!-- glass:end -->')
  if (start === -1 && end === -1) {
    console.log(`No glass islands on ${page.file}; skipping`)
    continue
  }
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Glass markers are missing from ${page.file}`)
  }
  const tags = [
    ...css.map((href) => `<link rel="stylesheet" href="${page.prefix}${href}">`),
    `<script type="module" src="${page.prefix}${js}"></script>`,
  ].join('\n  ')
  const next = `${html.slice(0, start)}<!-- glass:start -->\n  ${tags}\n  <!-- glass:end -->${html.slice(end + '<!-- glass:end -->'.length)}`
  writeFileSync(page.file, next)
  console.log(`glass tags -> ${page.file}`)
}

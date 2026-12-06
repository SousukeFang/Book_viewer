import { cp, mkdir } from 'node:fs/promises'

const output = new URL('../dist/renderer/pdfjs/', import.meta.url)
await mkdir(output, { recursive: true })
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(new URL(`../node_modules/pdfjs-dist/${name}`, import.meta.url), new URL(name, output), {
    recursive: true,
  })
}
const renderer = new URL('../dist/renderer/', import.meta.url)
for (const name of ['guide.pdf', 'app-icon.png']) {
  await cp(new URL(`../assets/${name}`, import.meta.url), new URL(name, renderer))
}
for (const name of ['pdfjs-dist', 'lucide', 'fflate']) {
  await cp(new URL(`../node_modules/${name}/LICENSE`, import.meta.url), new URL(`licenses/${name}.txt`, renderer))
}

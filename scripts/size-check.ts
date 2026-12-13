/**
 * Size budget for the card page, run after every build (`npm run build`).
 *
 * - First screen: the JS and CSS index.html loads before the greeting can show.
 * - Card page in all: everything the card page can ever load (3D code, detector worker…),
 *   found by following the file names each built chunk refers to. Debug-page code doesn't count.
 *
 * Sizes are gzipped, as served.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGET = {
  firstScreenKb: 30,
  totalKb: 1024,
}

const dist = resolve(import.meta.dirname, '..', 'dist')
const assets = join(dist, 'assets')
const files = new Set(readdirSync(assets))
const read = (name: string) => readFileSync(join(assets, name), 'utf8')
const gz = (name: string) => gzipSync(readFileSync(join(assets, name))).length / 1024
/** Built asset names mentioned in `text` (imports, dynamic imports, preload lists, worker URLs). */
const refs = (text: string) =>
  [...text.matchAll(/[\w.-]+\.(?:js|css)/g)].map((m) => m[0]).filter((f) => files.has(f))

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const firstScreen = [...new Set(refs(html))]
const all = new Set<string>()
const queue = [...firstScreen]
while (queue.length) {
  const file = queue.pop()!
  if (all.has(file)) continue
  all.add(file)
  if (file.endsWith('.js')) queue.push(...refs(read(file)))
}

const sum = (list: Iterable<string>) => [...list].reduce((s, f) => s + gz(f), 0)
const rows = [...all].sort((a, b) => gz(b) - gz(a))
const width = Math.max(...rows.map((f) => f.length))
console.log('Card page files (gzipped):')
for (const f of rows)
  console.log(
    `  ${f.padEnd(width)}  ${gz(f).toFixed(1).padStart(6)} KB${firstScreen.includes(f) ? '  first screen' : ''}`,
  )

const firstKb = sum(firstScreen)
const totalKb = sum(all)
const jsKb = sum([...all].filter((f) => f.endsWith('.js')))
console.log(`\nFirst screen: ${firstKb.toFixed(1)} KB (budget ${BUDGET.firstScreenKb} KB)`)
console.log(
  `Card page in all: ${totalKb.toFixed(1)} KB, of which JS ${jsKb.toFixed(1)} KB (budget ${BUDGET.totalKb} KB)`,
)

const over = [
  firstKb > BUDGET.firstScreenKb && 'first screen',
  totalKb > BUDGET.totalKb && 'card page in all',
].filter(Boolean)
if (over.length) {
  console.error(`\nOver budget: ${over.join(', ')}`)
  process.exit(1)
}

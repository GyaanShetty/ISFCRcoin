// Gzips the built files once, so the node sends about a third of the bytes to a room full of phones.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const dist = new URL('./dist/', import.meta.url).pathname
for (const f of readdirSync(dist, { recursive: true })) {
  if (/\.(js|css|svg|html|webmanifest)$/.test(f)) writeFileSync(join(dist, `${f}.gz`), gzipSync(readFileSync(join(dist, f)), { level: 9 }))
}

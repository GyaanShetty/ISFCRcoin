// Hashes for the bot miners on its own thread, so the node stays responsive.
// Plain JavaScript: worker threads don't go through the TypeScript loader.
import { hash } from 'node:crypto'
import { parentPort } from 'node:worker_threads'

const STEP_MS = 50
/** Each: { bot, buf (header with 8 nonce bytes last), target (hex, 64 digits), rate (hashes/s), nonce, owed } */
let jobs = []
let round = 0
let last = performance.now()

parentPort.on('message', (m) => {
  round = m.round
  jobs = m.jobs.map((j) => ({ ...j, buf: Buffer.from(j.prefix), nonce: BigInt(Math.floor(Math.random() * 2 ** 48)), owed: 0 }))
})

setInterval(() => {
  const now = performance.now()
  const dt = Math.min(200, now - last) / 1000 // after a sleep, don't try to catch up
  last = now
  for (const j of jobs) {
    j.owed += j.rate * dt
    for (; j.owed >= 1; j.owed--) {
      j.buf.writeBigUInt64BE(++j.nonce, j.buf.length - 8)
      const h = hash('sha256', j.buf, 'hex')
      if (h < j.target) {
        parentPort.postMessage({ round, bot: j.bot, found: j.nonce })
        jobs = []
        return
      }
    }
  }
}, STEP_MS)

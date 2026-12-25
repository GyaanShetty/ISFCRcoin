import { randomBytes, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const SECRET_NAMES = ['ADMIN_TOKEN', 'FAUCET_SEED', 'INSTRUCTOR_SEED'] as const

// No lookalikes, so the password can be typed from the terminal.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
const word = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')

/**
 * The instructor password and the two host keys. Anything not set by hand is made once and kept
 * next to the chain, readable by this user only, so no node ever runs on keys that are in the public code.
 */
export function ensureSecrets(env: NodeJS.ProcessEnv, dbPath: string): { file: string; created: boolean } {
  const file = join(dirname(dbPath), 'secrets.json')
  const saved: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  let created = false
  for (const name of SECRET_NAMES) {
    if (env[name]) continue
    if (!saved[name]) {
      saved[name] = name === 'ADMIN_TOKEN' ? `${word()}-${word()}-${word()}` : randomBytes(32).toString('hex')
      created = true
    }
    env[name] = saved[name]
  }
  if (created) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600 })
  }
  return { file, created }
}

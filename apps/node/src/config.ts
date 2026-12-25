import { fileURLToPath } from 'node:url'
import { type KeyPair, MAX_TARGET, hexToBytes, keyPairFromPrivate, sha256, utf8ToBytes } from '@isfcr/core'

export interface NodeConfig {
  port: number
  host: string
  dbPath: string
  chainName: string
  faucet: KeyPair
  instructor: KeyPair
  adminToken: string
  /** Skip join codes: any name gets a session (dev / trusted rooms). */
  openJoin: boolean
  /** How students get in: their own username and password, a join code, or any name. */
  login: 'accounts' | 'codes' | 'open'
  /** Off: no emails, and each password is the same as the username. On: random passwords, sent by email. */
  emailLogins: boolean
  smtpUrl?: string
  mailFrom?: string
  /** Address students open, as printed in the login email. */
  publicUrl?: string
  /** Initial global PoW target; retargeting takes over from here. */
  initialTarget: bigint
  /** Base URLs of peer seed nodes, e.g. http://10.0.0.2:8080 */
  peers: string[]
  /** Follow a peer's genesis (secondary seed node). */
  followPeer: boolean
  /** Fork demo: ignore governance-scheduled consensus switches. */
  oldRules: boolean
  /** Bot wallets: they send transactions, stake, and mine at `hashrate` hashes per second in total. */
  txgen: { enabled: boolean; bots: number; intervalMs: number; hashrate: number }
  /** Per-IP limits per minute (0 = off). */
  rateJoinPerMin: number
  rateWritePerMin: number
  /** Allowed browser origins (empty = any). */
  corsOrigins: string[]
  /** Trust X-Forwarded-For. Only when the node is reachable solely through the tunnel/proxy. */
  trustProxy: boolean
  webDist?: string
}

/** Keys anyone can work out from the public code. For tests, and to keep chains made before keys were private readable. */
export const devKeys = () => ({ faucet: keyPairFromPrivate(sha256(utf8ToBytes('isfcr-dev-faucet'))), instructor: keyPairFromPrivate(sha256(utf8ToBytes('isfcr-dev-instructor'))) })

function seedKey(env: NodeJS.ProcessEnv, envName: string, devLabel: string, warnings: string[]): KeyPair {
  const hex = env[envName]
  if (hex && !/^[0-9a-f]{64}$/i.test(hex)) throw new Error(`${envName} must be 64 hex characters (openssl rand -hex 32)`)
  if (hex) return keyPairFromPrivate(hexToBytes(hex))
  warnings.push(`${envName} not set; using an insecure dev key`)
  return keyPairFromPrivate(sha256(utf8ToBytes(devLabel)))
}

export function loadConfig(env = process.env): { config: NodeConfig; warnings: string[] } {
  const warnings: string[] = []
  const initialWork = BigInt(env.INITIAL_WORK ?? 1 << 18)
  const adminToken = env.ADMIN_TOKEN ?? 'dev-admin'
  if (!env.ADMIN_TOKEN) warnings.push('ADMIN_TOKEN not set; using "dev-admin"')
  // Fail closed: a production node must never run with publicly derivable keys or admin token.
  if (env.NODE_ENV === 'production' && env.ALLOW_INSECURE !== '1') {
    const missing = ['ADMIN_TOKEN', 'FAUCET_SEED', 'INSTRUCTOR_SEED'].filter((k) => !env[k])
    if (missing.length) throw new Error(`Refusing to start in production without: ${missing.join(', ')} (see ops/.env.example; ALLOW_INSECURE=1 overrides)`)
    if (env.ADMIN_TOKEN!.length < 12) throw new Error('ADMIN_TOKEN must be at least 12 characters')
  }
  if ((env.OPEN_JOIN ?? '0') === '1') warnings.push('OPEN_JOIN=1: anyone can mint unlimited faucet wallets. Use instructor-issued join codes for a real session')
  if (env.OPEN_JOIN !== '1' && env.JOIN_CODES !== '1' && env.EMAIL_LOGINS !== '1') warnings.push('passwords are the same as usernames, until students choose their own (Account > Change password). EMAIL_LOGINS=1 gives random ones')
  return {
    warnings,
    config: {
      port: Number(env.PORT ?? 8080),
      host: env.HOST ?? '0.0.0.0',
      dbPath: env.DB_PATH ?? './data/isfcr.sqlite',
      chainName: env.CHAIN_NAME ?? 'isfcr',
      faucet: seedKey(env, 'FAUCET_SEED', 'isfcr-dev-faucet', warnings),
      instructor: seedKey(env, 'INSTRUCTOR_SEED', 'isfcr-dev-instructor', warnings),
      adminToken,
      openJoin: (env.OPEN_JOIN ?? '0') === '1',
      login: env.OPEN_JOIN === '1' ? 'open' : env.JOIN_CODES === '1' ? 'codes' : 'accounts',
      emailLogins: env.EMAIL_LOGINS === '1',
      smtpUrl: env.SMTP_URL || undefined,
      mailFrom: env.MAIL_FROM || undefined,
      publicUrl: env.PUBLIC_URL?.replace(/\/$/, '') || undefined,
      initialTarget: MAX_TARGET / initialWork,
      peers: (env.PEERS ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
      followPeer: env.FOLLOW_PEER === '1',
      oldRules: env.OLD_RULES === '1',
      txgen: {
        enabled: (env.TXGEN ?? '1') === '1',
        bots: Number(env.TXGEN_BOTS ?? 8),
        intervalMs: Number(env.TXGEN_INTERVAL_MS ?? 600),
        // A node with peers shares its bots' keys with them, so only the main node mines by default.
        hashrate: Number(env.BOT_HASHRATE ?? (env.PEERS ? 0 : 150_000)),
      },
      // Defaults to the built web app in this repo, independent of the working directory.
      rateJoinPerMin: Number(env.RATE_JOIN_PER_MIN ?? 120),
      rateWritePerMin: Number(env.RATE_WRITE_PER_MIN ?? 1200),
      corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean),
      trustProxy: env.TRUST_PROXY === '1',
      webDist: env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url)),
    },
  }
}

import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { networkInterfaces } from 'node:os'
import { buildApi } from './api'
import { loadConfig } from './config'
import { Peer } from './gossip'
import { ensureSecrets } from './secrets'
import { IsfcrNode } from './node'

// Settings such as SMTP_URL live in apps/node/.env, which git ignores.
const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)

// The chain, password hashes and keys are readable by this user only.
process.umask(0o077)
// In production the keys must be set on purpose: loadConfig refuses to start without them.
const secrets = process.env.NODE_ENV === 'production' ? null : ensureSecrets(process.env, process.env.DB_PATH ?? './data/isfcr.sqlite')

const { config, warnings } = loadConfig()
for (const w of warnings) console.warn(`[config] ${w}`)

const node = new IsfcrNode(config)
node.start()
const peers = config.peers.map((url) => new Peer(node, url))
const app = await buildApi(node, peers)
try {
  await app.listen({ port: config.port, host: config.host })
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e
  console.error(`Port ${config.port} is already in use. The node may already be running; stop it first, or set PORT to another number.`)
  process.exit(1)
}
peers.forEach((p) => p.connect())

// 192.0.0.x and 169.254.x.x are placeholders no phone can reach. Home and campus ranges come first.
const isPrivate = (ip: string) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(ip)
const lan = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address)
  .filter((ip) => !/^(192\.0\.0|169\.254)\./.test(ip)).sort((a, b) => Number(isPrivate(b)) - Number(isPrivate(a)))
config.publicUrl ??= `http://${lan[0] ?? 'localhost'}:${config.port}`
console.log(`ISFCRcoin node up: chain ${node.chain.genesis.chainId}, height ${node.chain.height}`)
console.log(`  local:  http://localhost:${config.port}`)
for (const ip of lan) console.log(`  lan:    http://${ip}:${config.port}`)
if (!lan.length) console.warn('  lan:    none. Connect this computer to the Wi-Fi students use, then restart')
console.log(`  faucet: ${config.faucet.address}`)
console.log(`  instructor: ${config.instructor.address}${config.oldRules ? '  [OLD RULES: ignoring governance]' : ''}`)
console.log(`  sign-in: ${{ accounts: 'username and password', codes: 'join codes', open: 'any name' }[config.login]}${config.login === 'accounts' && config.emailLogins && !node.students.mailReady ? ' (email not set up: see .env.example)' : ''}`)
if (peers.length) console.log(`  peers:  ${config.peers.join(', ')}${config.followPeer ? ' (following)' : ''}`)

console.log(`  instructor page: http://localhost:${config.port}/#/admin`)
if (secrets?.created) console.log(`  instructor password: ${config.adminToken}\n  (made just now and kept in ${secrets.file}; it won't be shown here again)`)
else if (secrets) console.log(`  instructor password: in ${secrets.file}, or ADMIN_TOKEN if you set one`)
if (node.testKeys) console.warn('[config] this chain was started with public test keys. Press "Reset session" on the instructor page before a real class')

// One failed background task shouldn't end the class.
process.on('unhandledRejection', (e) => console.error('background task failed:', e))

const shutdown = async () => {
  peers.forEach((p) => p.close())
  await app.close()
  node.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

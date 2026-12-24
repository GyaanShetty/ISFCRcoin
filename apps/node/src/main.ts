import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { networkInterfaces } from 'node:os'
import { buildApi } from './api'
import { loadConfig } from './config'
import { Peer } from './gossip'
import { IsfcrNode } from './node'

// Settings such as SMTP_URL live in apps/node/.env, which git ignores.
const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { config, warnings } = loadConfig()
for (const w of warnings) console.warn(`[config] ${w}`)

const node = new IsfcrNode(config)
node.start()
const peers = config.peers.map((url) => new Peer(node, url))
const app = await buildApi(node, peers)
await app.listen({ port: config.port, host: config.host })
peers.forEach((p) => p.connect())

const lan = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address)
config.publicUrl ??= `http://${lan[0] ?? 'localhost'}:${config.port}`
console.log(`ISFCRcoin node up: chain ${node.chain.genesis.chainId}, height ${node.chain.height}`)
console.log(`  local:  http://localhost:${config.port}`)
for (const ip of lan) console.log(`  lan:    http://${ip}:${config.port}`)
console.log(`  faucet: ${config.faucet.address}`)
console.log(`  instructor: ${config.instructor.address}${config.oldRules ? '  [OLD RULES: ignoring governance]' : ''}`)
console.log(`  sign-in: ${{ accounts: 'username and password', codes: 'join codes', open: 'any name' }[config.login]}${config.login === 'accounts' && config.emailLogins && !node.students.mailReady ? ' (email not set up: see .env.example)' : ''}`)
if (peers.length) console.log(`  peers:  ${config.peers.join(', ')}${config.followPeer ? ' (following)' : ''}`)

const shutdown = async () => {
  peers.forEach((p) => p.close())
  await app.close()
  node.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

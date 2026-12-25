/** Copies the saved chain and accounts to a dated file. Safe while the node is running. */
import { existsSync } from 'node:fs'
import { backupFile, Store } from '../store'

process.umask(0o077)
const path = process.env.DB_PATH ?? './data/isfcr.sqlite'
if (!existsSync(path)) { console.error(`No saved chain at ${path}`); process.exit(1) }
const store = new Store(path)
const to = backupFile(path)
store.backup(to)
store.close()
console.log(`Saved ${to}`)

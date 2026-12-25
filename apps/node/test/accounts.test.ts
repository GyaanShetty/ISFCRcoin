import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { TxType, UNIT, blockFromJSON, blockToJSON, computeMerkleRoot, generateKeyPair, mineRange, signTx, txToJSON, type Block } from '@isfcr/core'
import { buildApi } from '../src/api'
import { loadConfig } from '../src/config'
import { IsfcrNode } from '../src/node'

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => { while (cleanups.length) await cleanups.pop()!() })

async function setup(env: Record<string, string> = {}) {
  const node = new IsfcrNode(loadConfig({ DB_PATH: ':memory:', TXGEN: '0', BOT_HASHRATE: '0', INITIAL_WORK: '16', EMAIL_LOGINS: '1', ...env }).config)
  node.start()
  const app = await buildApi(node)
  cleanups.push(async () => { await app.close(); node.close() })
  const call = async (method: 'GET' | 'POST', url: string, payload?: unknown, session = '') => {
    const r = await app.inject({ method, url, payload: payload as any, headers: { 'x-session': session, authorization: 'Bearer dev-admin' } })
    return { status: r.statusCode, body: r.json() }
  }
  return { node, call }
}

function seal(b: Block): Block {
  for (let s = 0n; ; s += 1_000_000n) {
    const r = mineRange(b.header, s, 1_000_000)
    if (r) { b.header.nonce = r.nonce; return b }
  }
}

/** A mail server that accepts everything and keeps what it was sent. */
async function fakeMail(refuse = '') {
  const mails: string[] = []
  const server = createServer((c) => {
    let data = false, buf = ''
    c.write('220 test\r\n')
    c.on('error', () => {})
    c.on('data', (d) => {
      buf += d
      for (;;) {
        if (data) {
          const end = buf.indexOf('\r\n.\r\n')
          if (end < 0) return
          mails.push(buf.slice(0, end)); buf = buf.slice(end + 5); data = false; c.write('250 ok\r\n'); continue
        }
        const nl = buf.indexOf('\r\n')
        if (nl < 0) return
        const line = buf.slice(0, nl); buf = buf.slice(nl + 2)
        if (/^DATA/i.test(line)) { data = true; c.write('354 go\r\n') }
        else if (/^QUIT/i.test(line)) c.end('221 bye\r\n')
        else if (refuse && /^RCPT/i.test(line) && line.includes(refuse)) c.write('550 no such mailbox\r\n')
        else c.write('250 ok\r\n')
      }
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  cleanups.push(() => new Promise<void>((r) => { server.close(() => r()) }))
  return { mails, url: `smtp://127.0.0.1:${(server.address() as any).port}` }
}

describe('student accounts', () => {
  it('emails each student a login that works, and reports addresses that bounce', async () => {
    const mail = await fakeMail('gone@')
    const { node, call } = await setup({ SMTP_URL: mail.url, MAIL_FROM: 'lab@example.org', PUBLIC_URL: 'http://lab.test:8080' })
    const add = await call('POST', '/api/admin/students', { text: 'Asha Rao, asha@example.org\nRavi, gone@example.org, ravi1\nno email here\nAsha again, ASHA@example.org' })
    expect(add.body.added).toEqual(['asha', 'ravi1'])
    expect(add.body.rejected).toHaveLength(2)
    expect((await call('POST', '/api/admin/students/email', { usernames: ['asha', 'ravi1'] })).body.sending).toBe(2)
    while (node.students.busy) await new Promise((r) => setTimeout(r, 10))

    const list = (await call('GET', '/api/admin/students')).body.students
    expect(list[0]).toMatchObject({ username: 'asha', mailError: null, joined: false })
    expect(list[0].emailedAt).toBeGreaterThan(0)
    expect(list[1].emailedAt).toBeNull()
    expect(list[1].mailError).toMatch(/no such mailbox/)
    expect(JSON.stringify(list)).not.toMatch(/hash|salt|token/)

    expect(mail.mails).toHaveLength(1)
    expect(mail.mails[0]).toContain('http://lab.test:8080')
    const password = /Password:\s+(\S+)/.exec(mail.mails[0])![1]
    const me = generateKeyPair()
    const ok = await call('POST', '/api/login', { username: 'Asha', password, address: me.address })
    expect(ok.body).toMatchObject({ name: 'Asha Rao', username: 'asha' })
    expect((await call('POST', '/api/faucet', { token: ok.body.token, address: me.address })).status).toBe(200)
  })

  it('with emails off, the password is the username and no address is needed', async () => {
    const { call } = await setup({ EMAIL_LOGINS: '0', SMTP_URL: 'smtp://127.0.0.1:1', MAIL_FROM: 'lab@example.org' })
    const add = await call('POST', '/api/admin/students', { text: 'PES1UG00CS001\nAsha Rao, asha\npes1ug00cs001\nRavi, ravi@example.org' })
    expect(add.body.added).toEqual(['pes1ug00cs001', 'asha', 'ravi'])
    expect(add.body.rejected).toHaveLength(1)
    const list = (await call('GET', '/api/admin/students')).body
    expect(list).toMatchObject({ simple: true, mailReady: false })
    const address = generateKeyPair().address
    expect((await call('POST', '/api/login', { username: 'asha', password: 'ravi', address })).status).toBe(401)
    expect((await call('POST', '/api/login', { username: 'PES1UG00CS001', password: 'PES1UG00CS001', address })).body.name).toBe('PES1UG00CS001')
    expect((await call('POST', '/api/admin/students/email', { usernames: ['ravi'] })).status).toBe(400)
  })

  it('without a login nobody can mine, send or claim coins', async () => {
    const { node, call } = await setup()
    await node.students.add('Asha, asha@example.org\nRavi, ravi@example.org')
    const [asha, ravi] = await node.students.passwords(['asha', 'ravi'])
    const me = generateKeyPair(), other = generateKeyPair()
    expect((await call('POST', '/api/join', { code: 'ASHA' })).status).toBe(400)
    expect((await call('POST', '/api/login', { username: 'asha', password: 'wrong', address: me.address })).status).toBe(401)
    expect((await call('POST', '/api/login', { username: 'nobody', password: 'wrong', address: me.address })).status).toBe(401)
    const token = (await call('POST', '/api/login', { ...asha, address: me.address })).body.token

    const block = async (addr: string) => blockToJSON(seal(blockFromJSON((await call('GET', `/api/template?proposer=${addr}`)).body.block)))
    expect((await call('POST', '/api/block', await block(me.address))).status).toBe(401)
    expect((await call('POST', '/api/block', await block(other.address), token)).status).toBe(403)
    expect((await call('POST', '/api/block', await block(me.address), token)).body.status).toBe('added')
    const tx = signTx({ chainId: node.chain.genesis.chainId, nonce: 0, fee: UNIT, body: { type: TxType.Transfer, to: other.address, amount: UNIT } }, me.privateKey, me.publicKey)
    expect((await call('POST', '/api/tx', txToJSON(tx))).status).toBe(401)
    expect((await call('POST', '/api/tx', txToJSON(tx), token)).status).toBe(200)

    // One login is one wallet, and one wallet is one student.
    expect((await call('POST', '/api/login', { ...asha, address: other.address })).status).toBe(409)
    expect((await call('POST', '/api/login', { ...ravi, address: me.address })).status).toBe(409)
  })

  it('a new password ends old sessions without a second faucet payout; a wallet reset starts fresh', async () => {
    const { node, call } = await setup()
    await node.students.add('Asha, asha@example.org')
    const [first] = await node.students.passwords(['asha'])
    const me = generateKeyPair()
    const t1 = (await call('POST', '/api/login', { ...first, address: me.address })).body.token
    expect((await call('POST', '/api/faucet', { token: t1, address: me.address })).status).toBe(200)
    const [second] = await node.students.passwords(['asha'])
    expect((await call('GET', '/api/session', undefined, t1)).status).toBe(401)
    expect((await call('POST', '/api/login', { ...first, address: me.address })).status).toBe(401)
    const t2 = (await call('POST', '/api/login', { ...second, address: me.address })).body.token
    expect((await call('POST', '/api/faucet', { token: t2, address: me.address })).body.error).toMatch(/already claimed/)
    await call('POST', '/api/admin/students/reset-wallet', { usernames: ['asha'] })
    const fresh = generateKeyPair()
    const t3 = (await call('POST', '/api/login', { ...second, address: fresh.address })).body.token
    expect((await call('POST', '/api/faucet', { token: t3, address: fresh.address })).status).toBe(200)
  })

  it('locks a login after ten wrong passwords, even when they arrive together', async () => {
    const { node, call } = await setup()
    await node.students.add('Asha, asha@example.org')
    const [real] = await node.students.passwords(['asha'])
    const address = generateKeyPair().address
    const tries = await Promise.all(Array.from({ length: 14 }, () => call('POST', '/api/login', { username: 'asha', password: 'x', address })))
    expect(tries.filter((r) => r.status === 401)).toHaveLength(10)
    expect((await call('POST', '/api/login', { ...real, address })).status).toBe(429)
  })
})

describe('dishonest miners', () => {
  it('refuses false blocks, says why, and leaves the chain and balances alone', async () => {
    const { node, call } = await setup({ OPEN_JOIN: '1' })
    const cheat = generateKeyPair(), victim = generateKeyPair()
    const b = blockFromJSON((await call('GET', `/api/template?proposer=${cheat.address}`)).body.block)
    ;(b.txs[0] as any).amount = 1000n * UNIT
    const forged = signTx({ chainId: node.chain.genesis.chainId, nonce: 0, fee: UNIT, body: { type: TxType.Transfer, to: cheat.address, amount: 50n * UNIT } }, victim.privateKey, victim.publicKey)
    b.txs.push({ ...forged, signature: new Uint8Array(64) })
    b.header.merkleRoot = computeMerkleRoot(b.txs)
    b.header.target = 1n
    const r = await call('POST', '/api/block', blockToJSON(b))
    expect(r.status).toBe(400)
    expect(r.body.reasons.join(' ')).toMatch(/pays its maker 1000 ISFCR.*without .* signature.*work was never done/)
    expect(node.chain.height).toBe(0)
    expect(node.balanceOf(cheat.address).balance).toBe('0')
    expect((await call('GET', '/api/falseblocks')).body).toHaveLength(1)
    expect(node.activity.recent()[0].kind).toBe('false')
  })

  it('refuses a block from a fast clock without calling its maker a cheat', async () => {
    const { node, call } = await setup({ OPEN_JOIN: '1' })
    const b = blockFromJSON((await call('GET', `/api/template?proposer=${generateKeyPair().address}`)).body.block)
    b.header.timestamp = Date.now() + 60_000
    const r = await call('POST', '/api/block', blockToJSON(b))
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/too far in the future/)
    expect(node.chain.height).toBe(0)
    expect((await call('GET', '/api/falseblocks')).body).toHaveLength(0)
  })

  it('a student can build a chain of their own once the instructor allows it, and it wins only when heavier', async () => {
    const { node, call } = await setup({ OPEN_JOIN: '1' })
    const honest = generateKeyPair().address, cheat = generateKeyPair().address
    const make = async (who: string, parent = '') => {
      const t = await call('GET', `/api/template?proposer=${who}&parent=${parent}`)
      if (t.status !== 200) return t
      return call('POST', '/api/block', blockToJSON(seal(blockFromJSON(t.body.block))))
    }
    await make(honest); await make(honest)
    const root = node.chain.genesisHash
    expect((await make(cheat, root)).body.error).toMatch(/switched off/)
    await call('POST', '/api/admin/dishonest', { on: true })
    expect((await call('GET', '/api/info')).body.dishonest).toBe(true)
    let r = await make(cheat, root)
    expect(r.body).toMatchObject({ status: 'added', main: false })
    for (let i = 0; i < 6 && !r.body.main; i++) r = await make(cheat, r.body.hash)
    expect(r.body.main).toBe(true)
    expect(node.leaderboard().map((x) => x.address)).toEqual([cheat])
  })
})

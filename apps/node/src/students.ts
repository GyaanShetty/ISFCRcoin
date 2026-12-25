import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { type Address, ValidationError } from '@isfcr/core'
import type { Mailer } from './mailer'
import type { Store, StudentRow } from './store'

const kdf = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>
// No lookalikes (0/O, 1/l/i), so a password can be typed from a printed sheet.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const EMAIL = /^[^\s@<>"(),:;]+@[^\s@<>"(),:;]+\.[^\s@<>"(),:;]+$/
const USERNAME = /^[a-z0-9][a-z0-9_.-]{1,31}$/
const DUMMY_SALT = randomBytes(16)

export class LoginError extends Error {
  constructor(message: string, readonly statusCode: number) { super(message) }
}

const newPassword = () => {
  const c = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`
}

/** Student accounts: only people on the instructor's list can sign in. Passwords are stored as scrypt hashes. */
export class Students {
  private sending = false

  constructor(private store: Store, private mailer: Mailer | null, private publicUrl: () => string,
    /** Passwords equal usernames, and no email is needed. */
    readonly simple = false,
    /** Wallets that belong to the host or the bots. No student may sign in as one. */
    private reserved: () => Address[] = () => []) {}

  get mailReady(): boolean { return !!this.mailer }

  /** One student per line, in any order: name, email, and optionally a username. In simple mode the email is optional. */
  async add(text: string): Promise<{ added: string[]; rejected: { line: string; why: string }[] }> {
    const added: string[] = []
    const rejected: { line: string; why: string }[] = []
    for (const raw of text.split(/\r?\n/).slice(0, 1000)) {
      const line = raw.trim()
      if (!line) continue
      const reject = (why: string) => rejected.push({ line: line.slice(0, 80), why })
      const parts = line.split(/[,;\t]/).map((p) => p.trim()).filter(Boolean)
      const at = parts.findIndex((p) => p.includes('@'))
      const email = parts[at]?.toLowerCase() ?? null
      if (!email && !this.simple) { reject('no valid email address'); continue }
      if (email && (email.length > 254 || !EMAIL.test(email))) { reject('no valid email address'); continue }
      const [name, username] = parts.filter((_, i) => i !== at)
      const wanted = (username ?? email?.split('@')[0] ?? name ?? '').toLowerCase().replace(/[^a-z0-9_.-]/g, '')
      if (!USERNAME.test(wanted)) { reject('the username needs 2 to 32 letters or digits'); continue }
      if (email && this.store.studentByEmail(email)) { reject('already on the list'); continue }
      let user = wanted
      if (this.store.student(user)) {
        if (username || !email) { reject(`the username ${user} is taken`); continue }
        for (let n = 2; this.store.student(user); n++) user = `${wanted.slice(0, 28)}${n}`
      }
      this.store.addStudent(user, (name ?? user).slice(0, 40), email)
      if (this.simple) await this.issue(this.store.student(user)!)
      added.push(user)
    }
    return { added, rejected }
  }

  list() {
    return this.store.listStudents().map((s) => ({
      username: s.username, name: s.name, email: s.email, ready: !!s.hash, joined: !!s.address, ownPassword: !!s.own_password, emailedAt: s.emailed_at, mailError: s.mail_error,
    }))
  }

  private async issue(s: StudentRow): Promise<string> {
    const password = this.simple ? s.username : newPassword()
    const salt = randomBytes(16)
    this.store.setPassword(s.username, salt.toString('hex'), (await kdf(password, salt, 32)).toString('hex'))
    return password
  }

  /** New passwords, returned once for the instructor to print. Only hashes are kept. */
  async passwords(usernames: string[]) {
    const out: { username: string; name: string; password: string }[] = []
    for (const u of usernames) {
      const s = this.store.student(u)
      if (s) out.push({ username: s.username, name: s.name, password: await this.issue(s) })
    }
    return out
  }

  /** Emails a new password to each student, one at a time. Runs in the background; progress shows in list(). */
  startSending(usernames: string[]): number {
    if (!this.mailer) throw new ValidationError('email is off or not set up on this node: fill in SMTP_URL and MAIL_FROM')
    if (this.sending) throw new ValidationError('still sending the last batch')
    const rows = usernames.map((u) => this.store.student(u)).filter((s): s is StudentRow => !!s?.email)
    this.sending = true
    this.sendAll(rows).catch((e) => console.error('sending logins stopped:', (e as Error).message)).finally(() => { this.sending = false })
    return rows.length
  }

  get busy(): boolean { return this.sending }

  private async sendAll(rows: StudentRow[]): Promise<void> {
    for (const s of rows) {
      try {
        const password = await this.issue(s)
        await this.mailer!({
          to: s.email!,
          subject: 'Your ISFCRcoin login',
          text: `Hi ${s.name},\n\nThis is your login for the ISFCRcoin blockchain lab.\n\nOpen:      ${this.publicUrl()}\nUsername:  ${s.username}\nPassword:  ${password}\n\nIt is yours alone. Anyone who has it can join as you.\nUse one device for the whole lab: your wallet stays in that browser.\n`,
        })
        this.store.setMailResult(s.username, Date.now(), null)
      } catch (e) {
        this.store.setMailResult(s.username, null, (e as Error).message.slice(0, 200))
      }
    }
  }

  /**
   * Checks the password and ties the account to one wallet address, so one login can't mine as several people.
   */
  async login(rawUser: string, password: string, address: Address): Promise<{ token: string; name: string; username: string }> {
    const s = this.store.student(rawUser.trim().toLowerCase())
    // Hash even for unknown usernames, so timing doesn't reveal who is on the list.
    // Usernames ignore capitals, so a password that equals one does too.
    if (this.simple && password.trim().toLowerCase() === s?.username) password = s.username
    const got = await kdf(password.slice(0, 200), s?.salt ? Buffer.from(s.salt, 'hex') : DUMMY_SALT, 32)
    if (!s?.hash || !timingSafeEqual(got, Buffer.from(s.hash, 'hex'))) throw new LoginError('wrong username or password', 401)
    if (this.reserved().includes(address)) throw new LoginError('this wallet is not a student wallet', 403)
    if (s.address && s.address !== address) throw new LoginError('your wallet is on another device', 409)
    if (!s.address) {
      if (this.store.studentByAddress(address)) throw new LoginError('this wallet belongs to another student', 409)
      this.store.bindStudent(s.username, address)
    }
    const token = s.token ?? randomBytes(16).toString('hex')
    if (!s.token) this.store.setStudentToken(s.username, token)
    return { token, name: s.name, username: s.username }
  }

  /** A password the student chose, known to nobody else. */
  async changePassword(token: string, password: string): Promise<void> {
    const s = this.byToken(token)
    if (!s) throw new LoginError('sign in first', 401)
    if (password.length < 8 || password.length > 200) throw new ValidationError('use at least 8 characters')
    if (password.trim().toLowerCase() === s.username) throw new ValidationError('pick something other than your username')
    const salt = randomBytes(16)
    this.store.setOwnPassword(s.username, salt.toString('hex'), (await kdf(password, salt, 32)).toString('hex'))
  }

  byToken(token: string): StudentRow | undefined {
    return token ? this.store.studentByToken(token) : undefined
  }

  /** Lost device: the next sign-in starts a new wallet with fresh faucet coins. Old sessions stop working. */
  resetWallet(username: string): void { this.store.unbindStudent(username) }
  remove(username: string): void { this.store.removeStudent(username) }
}

// SQLite-compatible database through libSQL. Money is stored as integer cents/paise to avoid float drift.
// - TURSO_DATABASE_URL set: hosted Turso database (needed on Vercel, whose disk is wiped)
// - otherwise: a local SQLite file (local development, Docker)
// Transactions take the write lock before reading, so balance checks + updates are atomic:
// two simultaneous "sell" requests can never spend the same USDT twice.
import { AsyncLocalStorage } from 'node:async_hooks'
import fs from 'node:fs'
import path from 'node:path'

const url = process.env.TURSO_DATABASE_URL || ''
const authToken = process.env.TURSO_AUTH_TOKEN
const remote = !!url && !url.startsWith('file:')
// The hosted client is plain JavaScript; only local files need the native binary (which Vercel may not bundle)
const loadLibsql = () => (remote ? import('@libsql/client/http') : import('@libsql/client'))

let client = null
async function connect() {
  const { createClient } = await loadLibsql()
  if (url) return createClient({ url, authToken })
  const file = path.resolve(process.env.DB_FILE || 'data/ryvexcoins.db')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return createClient({ url: 'file:' + file })
}
const getClient = () => (client ||= connect().catch((e) => { client = null; throw e }))

// A local file has a single writer, so writes from this process queue up here. Turso queues them itself.
let queue = Promise.resolve()
const lock = (fn) => {
  if (remote) return fn()
  const p = queue.then(fn)
  queue = p.catch(() => {})
  return p
}

const current = new AsyncLocalStorage() // the open transaction, if any
const plain = (r) => r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])))
const named = (a) => a.length === 1 && a[0] && typeof a[0] === 'object' && !Buffer.isBuffer(a[0])

export const db = {
  remote,
  hasToken: !!authToken,
  prepare(sql) {
    const isRead = /^\s*select/i.test(sql)
    const exec = async (args) => {
      const stmt = { sql, args: named(args) ? args[0] : args }
      const t = current.getStore()
      if (t) return t.execute(stmt)
      const c = await getClient()
      return isRead ? c.execute(stmt) : lock(() => c.execute(stmt))
    }
    return {
      get: async (...a) => plain(await exec(a))[0],
      all: async (...a) => plain(await exec(a)),
      run: async (...a) => ({ changes: (await exec(a)).rowsAffected }),
    }
  },
  // Same shape as before: db.transaction(fn) returns a function that runs fn atomically
  transaction: (fn) => (...args) => lock(async () => {
    const t = await (await getClient()).transaction('write')
    try {
      const out = await current.run(t, () => fn(...args))
      await t.commit()
      return out
    } catch (e) {
      if (!t.closed) await t.rollback().catch(() => {})
      throw e
    } finally { t.close() }
  }),
  close: async () => (await client)?.close(),
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL,
  pass_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', ref_code TEXT NOT NULL UNIQUE,
  referred_by TEXT REFERENCES users(id), usdt INTEGER NOT NULL DEFAULT 0, inr INTEGER NOT NULL DEFAULT 0,
  kyc_status TEXT NOT NULL DEFAULT 'none', kyc_json TEXT, frozen INTEGER NOT NULL DEFAULT 0,
  pin_hash TEXT, pin_fails INTEGER NOT NULL DEFAULT 0, pin_locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  CHECK (usdt >= 0 AND inr >= 0)
);
CREATE INDEX IF NOT EXISTS users_ref ON users(referred_by);
CREATE TABLE IF NOT EXISTS banks (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL,
  holder TEXT NOT NULL, bank_name TEXT, account TEXT, ifsc TEXT, upi TEXT,
  is_default INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS banks_user ON banks(user_id);
CREATE TABLE IF NOT EXISTS txns (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL, status TEXT NOT NULL,
  usdt INTEGER, inr INTEGER, fee INTEGER, rate REAL, network TEXT, address TEXT, tx_hash TEXT, utr TEXT,
  bank_json TEXT, note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS txns_user ON txns(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS txns_status ON txns(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS txns_hash ON txns(tx_hash) WHERE tx_hash IS NOT NULL AND type = 'deposit';
CREATE UNIQUE INDEX IF NOT EXISTS txns_utr ON txns(utr) WHERE utr IS NOT NULL AND type = 'buy';
CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  from_role TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rate_history (at INTEGER NOT NULL, rate REAL NOT NULL);
CREATE TABLE IF NOT EXISTS kyc_docs (user_id TEXT PRIMARY KEY REFERENCES users(id), mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL);
`
export async function migrate() {
  const c = await getClient()
  if (!remote) await c.execute('PRAGMA journal_mode = WAL')
  await c.executeMultiple(SCHEMA)
}

export const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
export const toC = (n) => Math.round(Number(n) * 100) // 12.34 -> 1234
export const fromC = (c) => (c == null ? null : c / 100)

export async function getSettings() {
  return JSON.parse((await db.prepare("SELECT v FROM settings WHERE k='main'").get())?.v || '{}')
}
export async function saveSettings(s) {
  await db.prepare("INSERT INTO settings(k,v) VALUES('main',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(JSON.stringify(s))
}

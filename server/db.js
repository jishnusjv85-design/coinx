// SQLite database (WAL mode). Money is stored as integer cents/paise to avoid float drift.
// better-sqlite3 runs each transaction synchronously, so balance checks + updates are atomic:
// two simultaneous "sell" requests can never spend the same USDT twice.
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

// On Vercel only /tmp is writable (and it is wiped between cold starts)
const dataDir = process.env.VERCEL ? '/tmp' : 'data'
const file = process.env.DB_FILE || path.resolve(dataDir, 'ryvexcoins.db')
fs.mkdirSync(path.dirname(file), { recursive: true })
export const db = new Database(file)
db.pragma('journal_mode = WAL')
db.pragma('synchronous = NORMAL')
db.pragma('busy_timeout = 5000')
db.pragma('foreign_keys = ON')

db.exec(`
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
`)

export const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
export const toC = (n) => Math.round(Number(n) * 100) // 12.34 -> 1234
export const fromC = (c) => (c == null ? null : c / 100)

export function getSettings() {
  return JSON.parse(db.prepare("SELECT v FROM settings WHERE k='main'").get()?.v || '{}')
}
export function saveSettings(s) {
  db.prepare("INSERT INTO settings(k,v) VALUES('main',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(JSON.stringify(s))
}

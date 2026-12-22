import express from 'express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import compression from 'compression'
import rateLimit from 'express-rate-limit'
import jwt from 'jsonwebtoken'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { db, migrate, uid, toC, fromC, getSettings, saveSettings } from './db.js'
import { seed, DEMO } from './seed.js'
import { hash, verify } from './crypto.js'

const PROD = process.env.NODE_ENV === 'production'
const SECRET = process.env.JWT_SECRET || (PROD ? null : 'dev-only-secret-change-me')
// Settings that must exist before the API can run. Reported by name (never by value) instead of crashing.
const missing = [
  !SECRET && 'JWT_SECRET',
  process.env.VERCEL && !db.remote && 'TURSO_DATABASE_URL', // Vercel's disk is wiped, so a hosted database is required there
  process.env.VERCEL && db.remote && !db.hasToken && 'TURSO_AUTH_TOKEN',
].filter(Boolean)
// KYC files uploaded by older versions live here; new ones are stored in the database
const UPLOADS = path.resolve(process.env.UPLOAD_DIR || 'data/uploads')

// Create tables + first data once per process. A failed attempt is retried on the next request.
let booting = null
export const ready = () => (booting ||= (async () => {
  if (missing.length) throw new Error('Server is not set up yet. Missing environment variables: ' + missing.join(', '))
  await migrate()
  await seed()
})().catch((e) => { booting = null; throw e }))

export const app = express()
app.set('trust proxy', 1) // behind nginx / load balancer
app.use(helmet({ contentSecurityPolicy: false }))
app.use(compression())
app.use(express.json({ limit: '3mb' })) // KYC images arrive as data URLs
app.use(cookieParser())

// Error helper: throw bad('message') anywhere in a handler
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code } }
const bad = (m) => new HttpError(400, m)
const wrap = (fn) => async (req, res) => {
  try { const out = await fn(req, res); if (!res.headersSent) res.json(out ?? { ok: true }) }
  catch (e) {
    if (e instanceof HttpError) return res.status(e.code).json({ error: e.message })
    if (String(e.message).includes('UNIQUE constraint failed: txns')) return res.status(409).json({ error: 'This reference was already submitted' })
    console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

// ---------- rate limits (per IP) ----------
app.use('/api/', rateLimit({ windowMs: 60_000, limit: Number(process.env.RATE_LIMIT || 600), standardHeaders: 'draft-7', legacyHeaders: false }))
const authLimit = rateLimit({ windowMs: 15 * 60_000, limit: Number(process.env.AUTH_RATE_LIMIT || 30), message: { error: 'Too many attempts. Try again in a few minutes.' } })

// Simple CSRF guard: state-changing calls must come from our own JS (custom header can't be sent cross-site without CORS)
app.use('/api/', (req, res, next) => {
  if (req.method !== 'GET' && req.get('x-requested-with') !== 'ryvexcoins') return res.status(403).json({ error: 'Bad request origin' })
  next()
})

app.use('/api/', async (_req, res, next) => {
  try { await ready(); next() }
  catch (e) {
    console.error('Startup failed:', e.message)
    res.status(503).json({ error: missing.length || e.setup ? e.message : 'The database is not reachable right now. Please try again.' })
  }
})

// ---------- auth ----------
const COOKIE = 'rc_token'
function setSession(res, userId) {
  const token = jwt.sign({ sub: userId }, SECRET, { expiresIn: '7d' })
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 7 * 86400000, path: '/' })
}
const getUserRow = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id)
async function optionalAuth(req, _res, next) {
  let sub = null
  try { sub = jwt.verify(req.cookies[COOKIE] || '', SECRET).sub } catch { /* not logged in */ }
  try { req.user = (sub && await getUserRow(sub)) || null; next() } catch (e) { next(e) }
}
app.use('/api/', optionalAuth)
const auth = (req, _res, next) => (req.user ? next() : next(new HttpError(401, 'Please log in')))
const admin = (req, _res, next) => (req.user?.role === 'admin' ? next() : next(new HttpError(403, 'Admin only')))
const active = async (u) => {
  if (u.frozen) throw bad('Your account is on hold. Contact support.')
  if ((await getSettings()).maintenance && u.role !== 'admin') throw bad('Trading is paused for maintenance. Try again shortly.')
}
async function checkPin(u, pin) {
  if (!u.pin_hash) throw bad('Set a transaction PIN in Profile first')
  if (u.pin_locked_until > Date.now()) throw bad('PIN locked after too many wrong tries. Try again in 15 minutes.')
  if (!(await verify(String(pin || ''), u.pin_hash))) {
    // Count in SQL so parallel guesses can't share one try
    const { fails } = await db.prepare('UPDATE users SET pin_fails=pin_fails+1 WHERE id=? RETURNING pin_fails fails').get(u.id)
    if (fails >= 5) await db.prepare('UPDATE users SET pin_fails=0, pin_locked_until=? WHERE id=?').run(Date.now() + 15 * 60_000, u.id)
    throw bad(fails >= 5 ? 'PIN locked for 15 minutes' : `Wrong PIN (${5 - fails} tries left)`)
  }
  if (u.pin_fails) await db.prepare('UPDATE users SET pin_fails=0 WHERE id=?').run(u.id)
}
const money = (v, label) => { const n = Number(v); if (!isFinite(n) || n <= 0) throw bad(`Enter a valid ${label}`); return toC(n) }
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max)
const newRef = async () => { let c; do c = 'RYX' + crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5); while (await db.prepare('SELECT 1 FROM users WHERE ref_code=?').get(c)); return c }

app.post('/api/auth/signup', authLimit, wrap(async (req, res) => {
  const name = str(req.body.name, 80), email = str(req.body.email, 120).toLowerCase(), phone = str(req.body.phone, 10), password = String(req.body.password || '')
  const code = str(req.body.refCode, 20).toUpperCase()
  if (name.length < 2) throw bad('Enter your full name')
  if (!/^\S+@\S+\.\S+$/.test(email)) throw bad('Enter a valid email')
  if (!/^[6-9]\d{9}$/.test(phone)) throw bad('Enter a 10-digit Indian mobile number')
  if (password.length < 6 || password.length > 100) throw bad('Password must be at least 6 characters')
  if (await db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw bad('An account with this email already exists')
  let referredBy = null
  if (code) { const r = await db.prepare('SELECT id FROM users WHERE ref_code=?').get(code); if (!r) throw bad('Referral code not found'); referredBy = r.id }
  const id = uid('u_')
  await db.prepare('INSERT INTO users(id,name,email,phone,pass_hash,ref_code,referred_by,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, name, email, phone, await hash(password), await newRef(), referredBy, Date.now())
  setSession(res, id)
}))
app.post('/api/auth/login', authLimit, wrap(async (req, res) => {
  const u = await db.prepare('SELECT * FROM users WHERE email=?').get(str(req.body.email, 120).toLowerCase())
  if (!u || !(await verify(String(req.body.password || ''), u.pass_hash))) throw new HttpError(401, 'Email or password is incorrect')
  setSession(res, u.id)
  return { ok: true, role: u.role }
}))
app.post('/api/auth/logout', wrap(async (_req, res) => { res.clearCookie(COOKIE, { path: '/' }) }))

// ---------- serialisers ----------
const userOut = (u) => ({
  id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, refCode: u.ref_code, referredBy: u.referred_by,
  balances: { usdt: fromC(u.usdt), inr: fromC(u.inr) }, kyc: { status: u.kyc_status, ...(u.kyc_json ? JSON.parse(u.kyc_json) : {}) },
  frozen: !!u.frozen, hasPin: !!u.pin_hash, createdAt: u.created_at,
})
const txOut = (t) => ({
  id: t.id, userId: t.user_id, userName: t.user_name, type: t.type, status: t.status, usdt: fromC(t.usdt), inr: fromC(t.inr), fee: fromC(t.fee),
  rate: t.rate, network: t.network, address: t.address, txHash: t.tx_hash, utr: t.utr, bank: t.bank_json ? JSON.parse(t.bank_json) : null,
  note: t.note, createdAt: t.created_at, updatedAt: t.updated_at,
})
const bankOut = (b) => ({ id: b.id, type: b.type, holder: b.holder, bankName: b.bank_name, account: b.account, ifsc: b.ifsc, upi: b.upi, isDefault: !!b.is_default })
const ticketsOut = (rows) => Promise.all(rows.map(async (k) => ({ id: k.id, userId: k.user_id, userName: k.user_name, subject: k.subject, status: k.status, createdAt: k.created_at, replies: await db.prepare('SELECT from_role "from", text, at FROM replies WHERE ticket_id=? ORDER BY id').all(k.id) })))
const publicSettings = (s) => ({ ...s, demo: DEMO })

// ---------- state: one call returns everything a screen needs ----------
app.get('/api/state', wrap(async (req) => {
  const s = await getSettings()
  const base = { settings: publicSettings(s), rateHistory: (await db.prepare('SELECT at, rate FROM rate_history ORDER BY at DESC LIMIT 30').all()).reverse(), notices: await db.prepare('SELECT id,title,body,created_at createdAt FROM notices ORDER BY created_at DESC LIMIT 20').all() }
  const u = req.user
  if (!u) return { ...base, me: null }
  const l1 = await db.prepare('SELECT id,name,created_at FROM users WHERE referred_by=?').all(u.id)
  const l2 = l1.length ? await db.prepare(`SELECT id,name,created_at,referred_by FROM users WHERE referred_by IN (${l1.map(() => '?').join(',')})`).all(...l1.map((x) => x.id)) : []
  const vol = db.prepare("SELECT coalesce(sum(usdt),0) v FROM txns WHERE user_id=? AND type='sell' AND status='completed'")
  const earned = await db.prepare("SELECT note FROM txns WHERE user_id=? AND type='commission'").all(u.id)
  const earnBy = async (lv) => fromC((await db.prepare("SELECT coalesce(sum(inr),0) v FROM txns WHERE user_id=? AND type='commission' AND note LIKE ?").get(u.id, lv + '%')).v)
  const member = async (m) => ({ id: m.id, name: m.name, joined: m.created_at, volume: fromC((await vol.get(m.id)).v), referredBy: m.referred_by })
  const out = {
    ...base,
    me: userOut(u),
    banks: (await db.prepare('SELECT * FROM banks WHERE user_id=? ORDER BY is_default DESC, created_at').all(u.id)).map(bankOut),
    txns: (await db.prepare('SELECT * FROM txns WHERE user_id=? ORDER BY created_at DESC LIMIT 200').all(u.id)).map(txOut),
    tickets: await ticketsOut(await db.prepare('SELECT * FROM tickets WHERE user_id=? ORDER BY created_at DESC LIMIT 50').all(u.id)),
    team: { l1: await Promise.all(l1.map(member)), l2: await Promise.all(l2.map(member)), earned: { l1: await earnBy('Level 1'), l2: await earnBy('Level 2') }, count: earned.length },
  }
  if (u.role === 'admin') {
    const users = await db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 1000').all()
    const names = Object.fromEntries(users.map((x) => [x.id, x.name]))
    const withName = (t) => ({ ...t, user_name: names[t.user_id] || t.user_id })
    out.admin = {
      settings: s,
      users: users.map(userOut),
      pending: (await db.prepare("SELECT * FROM txns WHERE status='pending' ORDER BY created_at").all()).map(withName).map(txOut),
      recent: (await db.prepare('SELECT * FROM txns ORDER BY created_at DESC LIMIT 300').all()).map(withName).map(txOut),
      tickets: await ticketsOut(await db.prepare('SELECT t.*, u.name user_name FROM tickets t JOIN users u ON u.id=t.user_id ORDER BY (t.status=\'open\') DESC, t.created_at DESC LIMIT 100').all()),
      stats: {
        users: (await db.prepare('SELECT count(*) n FROM users').get()).n,
        newToday: (await db.prepare('SELECT count(*) n FROM users WHERE created_at>?').get(Date.now() - 86400000)).n,
        sold24h: fromC((await db.prepare("SELECT coalesce(sum(usdt),0) v FROM txns WHERE type='sell' AND created_at>?").get(Date.now() - 86400000)).v),
        paid24h: fromC((await db.prepare("SELECT coalesce(sum(inr),0) v FROM txns WHERE type='withdraw_inr' AND status='completed' AND updated_at>?").get(Date.now() - 86400000)).v),
        usdtHeld: fromC((await db.prepare('SELECT coalesce(sum(usdt),0) v FROM users').get()).v),
        inrHeld: fromC((await db.prepare('SELECT coalesce(sum(inr),0) v FROM users').get()).v),
      },
    }
  }
  return out
}))

// ---------- wallet ----------
const insTx = db.prepare(`INSERT INTO txns(id,user_id,type,status,usdt,inr,fee,rate,network,address,tx_hash,utr,bank_json,note,created_at,updated_at)
  VALUES(@id,@user_id,@type,@status,@usdt,@inr,@fee,@rate,@network,@address,@tx_hash,@utr,@bank_json,@note,@t,@t)`)
const tx = (o) => insTx.run({ id: uid('tx_'), status: 'pending', usdt: null, inr: null, fee: null, rate: null, network: null, address: null, tx_hash: null, utr: null, bank_json: null, note: null, t: Date.now(), ...o })
const network = (s, id) => s.networks.find((n) => n.id === id) || (() => { throw bad('Choose a network') })()

app.post('/api/deposit', auth, wrap(async (req) => {
  const u = req.user; await active(u); const s = await getSettings()
  const n = network(s, req.body.network); const a = money(req.body.amount, 'amount'); const h = str(req.body.txHash, 120)
  if (a < toC(s.minDeposit)) throw bad(`Minimum deposit is ${s.minDeposit} USDT`)
  if (h.length < 8) throw bad('Paste the transaction hash from your wallet')
  await tx({ user_id: u.id, type: 'deposit', usdt: a, network: n.id, tx_hash: h })
}))
app.post('/api/buy', auth, wrap(async (req) => {
  const u = req.user; await active(u); const s = await getSettings(); const a = money(req.body.usdt, 'USDT amount'); const utr = str(req.body.utr, 20)
  if (a < toC(s.minSell)) throw bad(`Minimum order is ${s.minSell} USDT`)
  if (!/^\d{12}$/.test(utr)) throw bad('UTR / UPI reference must be 12 digits')
  await tx({ user_id: u.id, type: 'buy', usdt: a, rate: s.buyRate, inr: Math.round(a * s.buyRate), utr })
}))
export const effectiveRate = (s, usdt) => { const t = [...s.tiers].sort((a, b) => b.min - a.min).find((x) => usdt >= x.min); return +(s.sellRate + (t ? t.bonus : 0)).toFixed(2) }
const sellTx = db.transaction(async (userId, a, s) => {
  const u = await getUserRow(userId) // re-read inside the transaction: authoritative balance
  if (a > u.usdt) throw bad('Not enough USDT balance')
  const rate = effectiveRate(s, a / 100); const inr = Math.round(a * rate)
  await db.prepare('UPDATE users SET usdt=usdt-?, inr=inr+? WHERE id=?').run(a, inr, u.id)
  await tx({ user_id: u.id, type: 'sell', status: 'completed', usdt: a, rate, inr })
  const p1 = u.referred_by && await getUserRow(u.referred_by); const p2 = p1?.referred_by && await getUserRow(p1.referred_by)
  for (const [p, pct, lv] of [[p1, s.commission.l1, 'Level 1'], [p2, s.commission.l2, 'Level 2']]) {
    if (!p || !pct) continue
    const c = Math.round((inr * pct) / 100); if (!c) continue
    await db.prepare('UPDATE users SET inr=inr+? WHERE id=?').run(c, p.id)
    await tx({ user_id: p.id, type: 'commission', status: 'completed', inr: c, note: `${lv} · ${u.name} sold ${(a / 100).toLocaleString('en-IN')} USDT` })
  }
  return { rate, inr: inr / 100 }
})
app.post('/api/sell', auth, wrap(async (req) => {
  const u = req.user; await active(u); const s = await getSettings(); const a = money(req.body.usdt, 'USDT amount')
  if (a < toC(s.minSell)) throw bad(`Minimum sell is ${s.minSell} USDT`)
  return sellTx(u.id, a, s)
}))
const needKyc = (u) => { if (u.kyc_status !== 'approved') throw bad('Complete KYC verification to withdraw') }
app.post('/api/withdraw-inr', auth, wrap(async (req) => {
  const u = req.user; await active(u); needKyc(u); const s = await getSettings(); const a = money(req.body.amount, 'amount')
  if (a < toC(s.minWithdrawInr)) throw bad(`Minimum withdrawal is ₹${s.minWithdrawInr}`)
  if (a > toC(s.maxWithdrawInr)) throw bad(`Maximum per withdrawal is ₹${s.maxWithdrawInr.toLocaleString('en-IN')}`)
  const b = await db.prepare('SELECT * FROM banks WHERE id=? AND user_id=?').get(str(req.body.bankId, 40), u.id); if (!b) throw bad('Choose a payout account')
  await checkPin(u, req.body.pin)
  await db.transaction(async () => {
    const r = await db.prepare('UPDATE users SET inr=inr-? WHERE id=? AND inr>=?').run(a, u.id, a)
    if (!r.changes) throw bad('Not enough INR balance')
    await tx({ user_id: u.id, type: 'withdraw_inr', inr: a, bank_json: JSON.stringify(bankOut(b)) })
  })()
}))
app.post('/api/withdraw-usdt', auth, wrap(async (req) => {
  const u = req.user; await active(u); needKyc(u); const s = await getSettings(); const n = network(s, req.body.network); const a = money(req.body.amount, 'amount')
  const address = str(req.body.address, 120); if (address.length < 10) throw bad('Enter a valid wallet address')
  const fee = toC(n.fee)
  await checkPin(u, req.body.pin)
  await db.transaction(async () => {
    const r = await db.prepare('UPDATE users SET usdt=usdt-? WHERE id=? AND usdt>=?').run(a + fee, u.id, a + fee)
    if (!r.changes) throw bad(`Not enough USDT (amount + ${n.fee} USDT network fee)`)
    await tx({ user_id: u.id, type: 'withdraw_usdt', usdt: a, fee, network: n.id, address })
  })()
}))

// ---------- account ----------
app.post('/api/banks', auth, wrap(async (req) => {
  const u = req.user; const b = req.body; const holder = str(b.holder, 80); if (!holder) throw bad('Enter the account holder name')
  const count = (await db.prepare('SELECT count(*) n FROM banks WHERE user_id=?').get(u.id)).n; if (count >= 5) throw bad('You can save up to 5 payout accounts')
  const row = { id: uid('b_'), user_id: u.id, type: b.type === 'upi' ? 'upi' : 'bank', holder, bank_name: null, account: null, ifsc: null, upi: null, is_default: count ? 0 : 1, created_at: Date.now() }
  if (row.type === 'upi') { row.upi = str(b.upi, 60); if (!/^[\w.-]{2,}@[a-z]{2,}$/i.test(row.upi)) throw bad('Enter a valid UPI ID, like name@okaxis') }
  else {
    row.account = str(b.account, 18); row.ifsc = str(b.ifsc, 11).toUpperCase(); row.bank_name = str(b.bankName, 60) || 'Bank account'
    if (!/^\d{9,18}$/.test(row.account)) throw bad('Account number must be 9 to 18 digits')
    if (row.account !== str(b.confirm, 18)) throw bad('Account numbers do not match')
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(row.ifsc)) throw bad('Enter a valid IFSC, like FDRL0001023')
  }
  await db.prepare('INSERT INTO banks VALUES(@id,@user_id,@type,@holder,@bank_name,@account,@ifsc,@upi,@is_default,@created_at)').run(row)
}))
app.delete('/api/banks/:id', auth, wrap(async (req) => {
  await db.transaction(async () => {
    await db.prepare('DELETE FROM banks WHERE id=? AND user_id=?').run(req.params.id, req.user.id)
    if (!await db.prepare('SELECT 1 FROM banks WHERE user_id=? AND is_default=1').get(req.user.id)) await db.prepare('UPDATE banks SET is_default=1 WHERE id=(SELECT id FROM banks WHERE user_id=? ORDER BY created_at LIMIT 1)').run(req.user.id)
  })()
}))
app.post('/api/banks/:id/default', auth, wrap(async (req) => { await db.prepare('UPDATE banks SET is_default=(id=?) WHERE user_id=?').run(req.params.id, req.user.id) }))

app.post('/api/kyc', auth, wrap(async (req) => {
  const u = req.user; if (u.kyc_status === 'approved') throw bad('KYC is already verified')
  const fullName = str(req.body.fullName, 80), pan = str(req.body.pan, 10).toUpperCase(), dob = str(req.body.dob, 10)
  if (fullName.length < 3) throw bad('Enter your name as on PAN')
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw bad('Enter a valid PAN, like ABCDE1234F')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw bad('Enter your date of birth')
  const m = /^data:(image\/(png|jpeg|webp)|application\/pdf);base64,(.+)$/.exec(String(req.body.doc || ''))
  if (!m) throw bad('Upload a JPG, PNG, WEBP or PDF of your ID')
  const buf = Buffer.from(m[3], 'base64'); if (buf.length > 2 * 1024 * 1024) throw bad('File must be under 2 MB')
  const ext = m[2] || 'pdf'; const file = `${u.id}-${Date.now()}.${ext === 'jpeg' ? 'jpg' : ext}`
  await db.transaction(async () => {
    await db.prepare('INSERT INTO kyc_docs(user_id,mime,data,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mime=excluded.mime, data=excluded.data, created_at=excluded.created_at').run(u.id, m[1], buf, Date.now())
    await db.prepare("UPDATE users SET kyc_status='pending', kyc_json=? WHERE id=?").run(JSON.stringify({ fullName, pan, dob, docName: str(req.body.docName, 80) || file, file }), u.id)
  })()
}))
app.post('/api/profile', auth, wrap(async (req) => {
  const name = str(req.body.name, 80), phone = str(req.body.phone, 10)
  if (name.length < 2) throw bad('Enter your name'); if (!/^[6-9]\d{9}$/.test(phone)) throw bad('Enter a 10-digit mobile number')
  await db.prepare('UPDATE users SET name=?, phone=? WHERE id=?').run(name, phone, req.user.id)
}))
app.post('/api/password', auth, authLimit, wrap(async (req) => {
  if (!(await verify(String(req.body.old || ''), req.user.pass_hash))) throw bad('Current password is wrong')
  const n = String(req.body.next || ''); if (n.length < 6 || n.length > 100) throw bad('New password must be at least 6 characters')
  await db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(await hash(n), req.user.id)
}))
app.post('/api/pin', auth, authLimit, wrap(async (req) => {
  if (!(await verify(String(req.body.password || ''), req.user.pass_hash))) throw bad('Password is wrong')
  const pin = String(req.body.pin || ''); if (!/^\d{4}$/.test(pin)) throw bad('PIN must be 4 digits')
  await db.prepare('UPDATE users SET pin_hash=?, pin_fails=0, pin_locked_until=0 WHERE id=?').run(await hash(pin), req.user.id)
}))
app.post('/api/tickets', auth, wrap(async (req) => {
  const subject = str(req.body.subject, 120), message = str(req.body.message, 2000)
  if (subject.length < 3) throw bad('Add a subject'); if (message.length < 5) throw bad('Describe the issue')
  const id = uid('tk_'), t = Date.now()
  await db.transaction(async () => {
    await db.prepare("INSERT INTO tickets VALUES(?,?,?,'open',?)").run(id, req.user.id, subject, t)
    await db.prepare('INSERT INTO replies(ticket_id,from_role,text,at) VALUES(?,?,?,?)').run(id, 'user', message, t)
  })()
}))
app.post('/api/tickets/:id/reply', auth, wrap(async (req) => {
  const k = await db.prepare('SELECT * FROM tickets WHERE id=?').get(req.params.id)
  const isAdm = req.user.role === 'admin'
  if (!k || (!isAdm && k.user_id !== req.user.id)) throw new HttpError(404, 'Ticket not found')
  const text = str(req.body.text, 2000); if (!text) throw bad('Write a reply')
  await db.prepare('INSERT INTO replies(ticket_id,from_role,text,at) VALUES(?,?,?,?)').run(k.id, isAdm ? 'admin' : 'user', text, Date.now())
  await db.prepare('UPDATE tickets SET status=? WHERE id=?').run(isAdm ? 'answered' : 'open', k.id)
}))
app.post('/api/tickets/:id/close', auth, wrap(async (req) => {
  await db.prepare("UPDATE tickets SET status='closed' WHERE id=? AND (user_id=? OR ?)").run(req.params.id, req.user.id, req.user.role === 'admin' ? 1 : 0)
}))

// ---------- admin ----------
app.post('/api/admin/txns/:id/approve', auth, admin, wrap(async (req) => {
  await db.transaction(async () => {
    const t = await db.prepare("SELECT * FROM txns WHERE id=? AND status='pending'").get(req.params.id); if (!t) throw bad('Already processed')
    if (t.type === 'deposit' || t.type === 'buy') await db.prepare('UPDATE users SET usdt=usdt+? WHERE id=?').run(t.usdt, t.user_id)
    const ref = str(req.body.ref, 60) || null
    await db.prepare("UPDATE txns SET status='completed', updated_at=?, utr=coalesce(?,utr), tx_hash=CASE WHEN type='withdraw_usdt' THEN coalesce(?,tx_hash) ELSE tx_hash END WHERE id=?")
      .run(Date.now(), t.type === 'withdraw_inr' ? ref : null, t.type === 'withdraw_usdt' ? ref : null, t.id)
  })()
}))
app.post('/api/admin/txns/:id/reject', auth, admin, wrap(async (req) => {
  await db.transaction(async () => {
    const t = await db.prepare("SELECT * FROM txns WHERE id=? AND status='pending'").get(req.params.id); if (!t) throw bad('Already processed')
    if (t.type === 'withdraw_inr') await db.prepare('UPDATE users SET inr=inr+? WHERE id=?').run(t.inr, t.user_id)
    if (t.type === 'withdraw_usdt') await db.prepare('UPDATE users SET usdt=usdt+? WHERE id=?').run(t.usdt + t.fee, t.user_id)
    await db.prepare("UPDATE txns SET status='rejected', note=?, updated_at=? WHERE id=?").run(str(req.body.note, 200) || 'Rejected by admin', Date.now(), t.id)
  })()
}))
app.post('/api/admin/kyc/:userId', auth, admin, wrap(async (req) => {
  const u = await getUserRow(req.params.userId); if (!u) throw bad('User not found')
  const k = { ...(u.kyc_json ? JSON.parse(u.kyc_json) : {}), note: str(req.body.note, 200) }
  await db.prepare('UPDATE users SET kyc_status=?, kyc_json=? WHERE id=?').run(req.body.approve ? 'approved' : 'rejected', JSON.stringify(k), u.id)
}))
app.get('/api/admin/kyc-doc/:userId', auth, admin, async (req, res) => {
  const d = await db.prepare('SELECT mime, data FROM kyc_docs WHERE user_id=?').get(req.params.userId)
  if (d) return res.set('Cache-Control', 'private, no-store').type(d.mime).send(Buffer.from(d.data))
  const u = await getUserRow(req.params.userId); const f = u?.kyc_json && JSON.parse(u.kyc_json).file
  if (!f || !fs.existsSync(path.join(UPLOADS, path.basename(f)))) return res.status(404).json({ error: 'No document uploaded' })
  res.sendFile(path.join(UPLOADS, path.basename(f)))
})
app.post('/api/admin/settings', auth, admin, wrap(async (req) => {
  const cur = await getSettings(); const b = req.body; const nextS = { ...cur }
  const pos = (v, k) => { const n = Number(v); if (!isFinite(n) || n < 0) throw bad(`Invalid ${k}`); return n }
  ;['sellRate', 'buyRate', 'minDeposit', 'minSell', 'minWithdrawInr', 'maxWithdrawInr'].forEach((k) => { if (b[k] !== undefined) nextS[k] = pos(b[k], k) })
  if (b.commission) nextS.commission = { l1: pos(b.commission.l1, 'L1 %'), l2: pos(b.commission.l2, 'L2 %') }
  if (b.tiers) nextS.tiers = b.tiers.map((t) => ({ min: pos(t.min, 'tier min'), bonus: pos(t.bonus, 'tier bonus') }))
  if (b.networks) nextS.networks = cur.networks.map((n) => { const x = b.networks.find((y) => y.id === n.id) || {}; return { ...n, address: str(x.address ?? n.address, 120), fee: x.fee !== undefined ? pos(x.fee, 'fee') : n.fee } })
  if (b.upiId !== undefined) nextS.upiId = str(b.upiId, 60)
  if (b.maintenance !== undefined) nextS.maintenance = !!b.maintenance
  if (nextS.buyRate < nextS.sellRate) throw bad('Buy rate should be higher than sell rate')
  await saveSettings(nextS)
  if (nextS.sellRate !== cur.sellRate) await db.prepare('INSERT INTO rate_history VALUES(?,?)').run(Date.now(), nextS.sellRate)
}))
app.post('/api/admin/users/:id/freeze', auth, admin, wrap(async (req) => { await db.prepare("UPDATE users SET frozen=? WHERE id=? AND role!='admin'").run(req.body.frozen ? 1 : 0, req.params.id) }))
app.post('/api/admin/users/:id/adjust', auth, admin, wrap(async (req) => {
  const asset = req.body.asset === 'inr' ? 'inr' : 'usdt'; const d = toC(req.body.delta); if (!d) throw bad('Enter a non-zero amount')
  await db.transaction(async () => {
    const r = await db.prepare(`UPDATE users SET ${asset}=${asset}+? WHERE id=? AND ${asset}+?>=0`).run(d, req.params.id, d)
    if (!r.changes) throw bad('Balance cannot go below zero')
    await tx({ user_id: req.params.id, type: 'adjust', status: 'completed', [asset]: Math.abs(d), note: `Admin ${d > 0 ? 'credit' : 'debit'} (${asset.toUpperCase()})${req.body.reason ? ': ' + str(req.body.reason, 120) : ''}` })
  })()
}))
app.post('/api/admin/notices', auth, admin, wrap(async (req) => {
  const title = str(req.body.title, 120), body = str(req.body.body, 1000); if (!title || !body) throw bad('Add a title and message')
  await db.prepare('INSERT INTO notices VALUES(?,?,?,?)').run(uid('n_'), title, body, Date.now())
}))
app.delete('/api/admin/notices/:id', auth, admin, wrap(async (req) => { await db.prepare('DELETE FROM notices WHERE id=?').run(req.params.id) }))

app.get('/api/health', (_req, res) => res.json({ ok: true, uptime: process.uptime() }))
app.use('/api/', (_req, res) => res.status(404).json({ error: 'Not found' }))
// error from middleware (auth/admin)
app.use((err, _req, res, _next) => res.status(err.code && err.code < 600 ? err.code : 500).json({ error: err.message || 'Server error' }))

// ---------- serve the built React app ----------
const dist = path.resolve(process.env.WEB_DIST || '../dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { maxAge: '1h', index: false }))
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

// Vercel starts this file directly and needs the app as the default export
export default app

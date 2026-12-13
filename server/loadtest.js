// Simulates N real users at the same time against a running server.
// Usage: start the server with RATE_LIMIT=100000 AUTH_RATE_LIMIT=100000 (all test traffic comes from one IP),
// then: node loadtest.js [users=100] [seconds=30] [baseUrl=http://localhost:4000]
const N = Number(process.argv[2] || 100)
const SECS = Number(process.argv[3] || 30)
const BASE = process.argv[4] || 'http://localhost:4000'
const H = { 'content-type': 'application/json', 'x-requested-with': 'ryvexcoins' }
const lat = {}; let errors = 0, total = 0
const errSamples = []

async function call(name, path, { method = 'GET', body, cookie } = {}) {
  const t = performance.now()
  const r = await fetch(BASE + '/api' + path, { method, headers: { ...H, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const ms = performance.now() - t
  ;(lat[name] ||= []).push(ms); total++
  const data = await r.json().catch(() => ({}))
  if (!r.ok && r.status >= 500) { errors++; if (errSamples.length < 5) errSamples.push(`${name} ${r.status} ${data.error}`) }
  return { r, data, cookie: r.headers.get('set-cookie')?.split(';')[0] }
}
let sellRejects = 0
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] }

// 1) admin login
const adm = await call('login', '/auth/login', { method: 'POST', body: { email: 'admin@ryvexcoins.com', password: process.env.ADMIN_PASSWORD || 'admin123' } })
if (!adm.r.ok) throw new Error('admin login failed: ' + JSON.stringify(adm.data))
const admin = adm.cookie

// 2) N users sign up at the same moment
const stamp = Date.now().toString(36)
let t0 = performance.now()
const users = await Promise.all(Array.from({ length: N }, async (_, i) => {
  const s = await call('signup', '/auth/signup', { method: 'POST', body: { name: 'Load User ' + i, email: `load${i}.${stamp}@test.local`, phone: '9' + String(100000000 + i).slice(0, 9), password: 'secret123', refCode: i ? '' : 'RYX7K2Q' } })
  if (!s.r.ok) throw new Error('signup failed: ' + JSON.stringify(s.data))
  return s.cookie
}))
console.log(`${N} simultaneous sign-ups: ${(performance.now() - t0).toFixed(0)} ms total`)

// fund each user with 1,000 USDT through the admin API
const st = await call('state', '/state', { cookie: admin })
const ids = st.data.admin.users.filter((u) => u.email.endsWith(stamp + '@test.local')).map((u) => [u.email, u.id])
const idOf = Object.fromEntries(ids)
const emails = Array.from({ length: N }, (_, i) => `load${i}.${stamp}@test.local`)
await Promise.all(emails.map((e) => call('adjust', `/admin/users/${idOf[e]}/adjust`, { method: 'POST', cookie: admin, body: { asset: 'usdt', delta: 1000, reason: 'load test' } })))

// 3) double-spend check: one user fires 20 sells of 1,000 USDT at the same instant
const ds = await Promise.all(Array.from({ length: 20 }, () => call('sell', '/sell', { method: 'POST', cookie: users[0], body: { usdt: 1000 } })))
const okSells = ds.filter((x) => x.r.ok).length
console.log(`Double-spend test: ${okSells} of 20 parallel full-balance sells succeeded (must be 1)`)

// 4) every user active for SECS seconds: refresh, sell small amounts, submit deposits, open history
t0 = performance.now()
const end = Date.now() + SECS * 1000
let sold = 0
await Promise.all(users.slice(1).map(async (c, i) => {
  let k = 0
  while (Date.now() < end) {
    await call('state', '/state', { cookie: c })
    const s = await call('sell', '/sell', { method: 'POST', cookie: c, body: { usdt: 10 } }); if (s.r.ok) sold += 10
    if (k % 3 === 0) await call('deposit', '/deposit', { method: 'POST', cookie: c, body: { network: 'TRC20', amount: 20, txHash: `lt${stamp}u${i}k${k}` } })
    k++
    await new Promise((r) => setTimeout(r, 200 + Math.random() * 300)) // think time
  }
}))
const secs = (performance.now() - t0) / 1000

// 5) consistency: users' USDT must equal 1000 - sold for each active user
const after = await call('state', '/state', { cookie: admin })
const loadUsers = after.data.admin.users.filter((u) => u.email.endsWith(stamp + '@test.local'))
const usdtLeft = loadUsers.reduce((a, u) => a + u.balances.usdt, 0)
const expected = N * 1000 - 1000 - sold

console.log(`\n${N} users active for ${secs.toFixed(1)} s · ${total} requests · ${(total / secs).toFixed(0)} req/s · server errors: ${errors}`)
console.log('endpoint      count   p50 ms   p95 ms   p99 ms')
for (const [k, a] of Object.entries(lat)) console.log(`${k.padEnd(12)} ${String(a.length).padStart(6)} ${pct(a, 50).toFixed(1).padStart(8)} ${pct(a, 95).toFixed(1).padStart(8)} ${pct(a, 99).toFixed(1).padStart(8)}`)
console.log(`\nBalance check: USDT left ${usdtLeft.toFixed(2)} vs expected ${expected.toFixed(2)} → ${Math.abs(usdtLeft - expected) < 0.01 ? 'OK' : 'MISMATCH'}`)
if (errSamples.length) console.log('Error samples:', errSamples)

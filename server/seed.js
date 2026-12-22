// Creates default settings, the admin account and (when DEMO is on) demo data.
import { hashSync } from './crypto.js'
import { db, uid, toC, saveSettings, getSettings } from './db.js'

const DAY = 86400000
// Demo logins are public, so production only gets them when SEED_DEMO=true is set on purpose
export const DEMO = process.env.SEED_DEMO ? process.env.SEED_DEMO !== 'false' : process.env.NODE_ENV !== 'production'
export const DEFAULT_SETTINGS = {
  sellRate: 92.4, buyRate: 94.1,
  tiers: [{ min: 0, bonus: 0 }, { min: 500, bonus: 0.3 }, { min: 2000, bonus: 0.6 }],
  minDeposit: 10, minSell: 10, minWithdrawInr: 500, maxWithdrawInr: 200000,
  commission: { l1: 0.3, l2: 0.1 },
  upiId: 'ryvexcoins@demo', upiName: 'RyvexCoins',
  networks: [
    { id: 'TRC20', name: 'Tron (TRC20)', fee: 1, eta: '~3 min', address: 'DEMO-TRC20-not-a-real-wallet' },
    { id: 'BEP20', name: 'BNB Chain (BEP20)', fee: 0.5, eta: '~2 min', address: 'DEMO-BEP20-not-a-real-wallet' },
    { id: 'ERC20', name: 'Ethereum (ERC20)', fee: 5, eta: '~6 min', address: 'DEMO-ERC20-not-a-real-wallet' },
  ],
  maintenance: false,
}

export async function seed() {
  if ((await db.prepare('SELECT count(*) n FROM users').get()).n) return
  const adminPass = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? null : 'admin123')
  if (!adminPass || (process.env.NODE_ENV === 'production' && adminPass.length < 8)) {
    throw Object.assign(new Error('Server is not set up yet. Set ADMIN_PASSWORD (8 characters or more) to create the admin account.'), { setup: true })
  }
  const t = Date.now()
  const hash = (p) => hashSync(p)
  const insU = db.prepare(`INSERT INTO users(id,name,email,phone,pass_hash,role,ref_code,referred_by,usdt,inr,kyc_status,kyc_json,pin_hash,created_at)
    VALUES(@id,@name,@email,@phone,@pass_hash,@role,@ref_code,@referred_by,@usdt,@inr,@kyc_status,@kyc_json,@pin_hash,@created_at)`)
  const insT = db.prepare(`INSERT INTO txns(id,user_id,type,status,usdt,inr,fee,rate,network,address,tx_hash,utr,bank_json,note,created_at,updated_at)
    VALUES(@id,@user_id,@type,@status,@usdt,@inr,@fee,@rate,@network,@address,@tx_hash,@utr,@bank_json,@note,@created_at,@created_at)`)
  const u = (o) => insU.run({ role: 'user', referred_by: null, usdt: 0, inr: 0, kyc_status: 'none', kyc_json: null, pin_hash: null, created_at: t, ...o })
  const tx = (o) => insT.run({ id: uid('tx_'), status: 'completed', usdt: null, inr: null, fee: null, rate: null, network: null, address: null, tx_hash: null, utr: null, bank_json: null, note: null, created_at: t, ...o })

  await db.transaction(async () => {
    if ((await db.prepare('SELECT count(*) n FROM users').get()).n) return // another server copy got here first
    await saveSettings({ ...DEFAULT_SETTINGS, ...(await getSettings()) })
    await u({ id: 'u_admin', name: 'RyvexCoins Admin', email: process.env.ADMIN_EMAIL || 'admin@ryvexcoins.com', phone: '9000000000', pass_hash: hash(adminPass), role: 'admin', ref_code: 'RYXADMIN', created_at: t - 90 * DAY })

    let r = 90.6
    for (let i = 29; i >= 0; i--) { r += Math.sin(i * 1.7) * 0.25 + 0.06; await db.prepare('INSERT INTO rate_history VALUES(?,?)').run(t - i * DAY, i ? +r.toFixed(2) : DEFAULT_SETTINGS.sellRate) }
    if (!DEMO) return

    const bank1 = { id: 'b_demo1', type: 'bank', holder: 'Arjun Menon', bank_name: 'Federal Bank', account: '10230100045678', ifsc: 'FDRL0001023', upi: null }
    const bank2 = { id: 'b_demo2', type: 'upi', holder: 'Arjun Menon', bank_name: null, account: null, ifsc: null, upi: 'arjun.menon@okaxis' }
    await u({ id: 'u_demo', name: 'Arjun Menon', email: 'demo@ryvexcoins.com', phone: '9847012345', pass_hash: hash('demo123'), ref_code: 'RYX7K2Q', usdt: toC(1248.5), inr: toC(18420), kyc_status: 'approved', kyc_json: JSON.stringify({ fullName: 'Arjun Menon', pan: 'ABCPM1234K', dob: '1994-06-12', docName: 'pan-card.jpg' }), pin_hash: hash('1234'), created_at: t - 40 * DAY })
    const insB = db.prepare('INSERT INTO banks(id,user_id,type,holder,bank_name,account,ifsc,upi,is_default,created_at) VALUES(@id,@user_id,@type,@holder,@bank_name,@account,@ifsc,@upi,@is_default,@created_at)')
    await insB.run({ ...bank1, user_id: 'u_demo', is_default: 1, created_at: t })
    await insB.run({ ...bank2, user_id: 'u_demo', is_default: 0, created_at: t })

    const team = [['Fathima Rahman', 'u_t1', 'u_demo', 12, 3200], ['Vishnu Prasad', 'u_t2', 'u_demo', 9, 1450], ['Neha Kurian', 'u_t3', 'u_demo', 4, 0], ['Rahul Das', 'u_t4', 'u_t1', 3, 820], ['Sneha Pillai', 'u_t5', 'u_t1', 1, 300]]
    const pass = hash('pass123')
    for (const [i, [name, id, by, d, vol]] of team.entries()) {
      await u({ id, name, email: name.split(' ')[0].toLowerCase() + '@example.com', phone: '98470' + String(10000 + i * 731).slice(0, 5), pass_hash: pass, ref_code: 'RYXT' + i + 'A', referred_by: by, usdt: toC(100 * i), created_at: t - d * DAY, ...(i === 0 ? { kyc_status: 'pending', kyc_json: JSON.stringify({ fullName: name, pan: 'BQRPR5521L', dob: '1997-02-03', docName: 'aadhaar-front.png' }) } : {}) })
      if (vol) await tx({ user_id: id, type: 'sell', usdt: toC(vol), rate: 92.2, inr: Math.round(toC(vol) * 92.2), created_at: t - 6 * DAY })
    }

    const out = (b) => JSON.stringify({ id: b.id, type: b.type, holder: b.holder, bankName: b.bank_name, account: b.account, ifsc: b.ifsc, upi: b.upi })
    const b1 = out(bank1), b2 = out(bank2)
    await tx({ user_id: 'u_demo', type: 'deposit', usdt: toC(500), network: 'TRC20', tx_hash: 'demo7f3a9c0e21b', created_at: t - 13 * DAY })
    await tx({ user_id: 'u_demo', type: 'sell', usdt: toC(300), rate: 92.1, inr: toC(27630), created_at: t - 12 * DAY })
    await tx({ user_id: 'u_demo', type: 'withdraw_inr', inr: toC(25000), bank_json: b1, utr: 'FDRLN24330918823', created_at: t - 11 * DAY })
    await tx({ user_id: 'u_demo', type: 'buy', usdt: toC(200), rate: 94.0, inr: toC(18800), utr: '433012998812', created_at: t - 8 * DAY })
    await tx({ user_id: 'u_demo', type: 'deposit', usdt: toC(1000), network: 'BEP20', tx_hash: 'demo0x9be144ac', created_at: t - 5 * DAY })
    await tx({ user_id: 'u_demo', type: 'commission', inr: toC(296.4), note: 'Level 1 · Fathima Rahman sold 1,000 USDT', created_at: t - 4 * DAY })
    await tx({ user_id: 'u_demo', type: 'sell', usdt: toC(150), rate: 92.4, inr: toC(13860), created_at: t - 3 * DAY })
    await tx({ user_id: 'u_demo', type: 'withdraw_usdt', usdt: toC(50), fee: toC(1), network: 'TRC20', address: 'TQ4demoAddressX9', tx_hash: 'demoa1c077fd', created_at: t - 2 * DAY })
    await tx({ user_id: 'u_demo', type: 'commission', inr: toC(73.9), note: 'Level 2 · Rahul Das sold 800 USDT', created_at: t - DAY })
    await tx({ user_id: 'u_demo', type: 'deposit', status: 'pending', usdt: toC(250), network: 'TRC20', tx_hash: 'democ44d9a10', created_at: t - 3600000 })
    await tx({ user_id: 'u_demo', type: 'withdraw_inr', status: 'pending', inr: toC(5000), bank_json: b2, created_at: t - 1800000 })
    await tx({ user_id: 'u_t2', type: 'buy', status: 'pending', usdt: toC(120), rate: 94.1, inr: toC(11292), utr: '433019920011', created_at: t - 2400000 })

    await db.prepare('INSERT INTO notices VALUES(?,?,?,?)').run('n1', 'Higher rates for big orders', 'Sell 2,000 USDT or more in one order and get +₹0.60 per USDT on top of the live rate.', t - 2 * DAY)
    await db.prepare('INSERT INTO notices VALUES(?,?,?,?)').run('n2', 'BEP20 deposits are live', 'You can now deposit USDT on BNB Chain with a lower network fee.', t - 9 * DAY)
    await db.prepare('INSERT INTO tickets VALUES(?,?,?,?,?)').run('tk1', 'u_demo', 'UPI payout taking long', 'answered', t - DAY)
    await db.prepare('INSERT INTO replies(ticket_id,from_role,text,at) VALUES(?,?,?,?)').run('tk1', 'user', 'My withdrawal to UPI is still pending, can you check?', t - DAY)
    await db.prepare('INSERT INTO replies(ticket_id,from_role,text,at) VALUES(?,?,?,?)').run('tk1', 'admin', 'Hi Arjun, payouts go out in batches every 30 minutes. Yours is in the next batch.', t - DAY + 3600000)
  })()
}

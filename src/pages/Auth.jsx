import { useState } from 'react'
import { login, signup } from '../store'
import { CoinMark, Wordmark, Field, useRun, useDb, go, inr, Btn } from '../components/ui'

function AuthFrame({ children }) {
  const s = useDb().settings
  return (
    <div className="auth">
      <section className="auth-art">
        <Wordmark size={40} />
        <div className="art-coins" aria-hidden="true">
          <CoinMark size={200} />
          <span className="c2"><CoinMark size={104} /></span>
          <span className="c3"><CoinMark size={64} /></span>
        </div>
        <h2>Sell USDT, get rupees in your bank.</h2>
        {s && (
          <div className="auth-rates">
            <div><span>We buy at</span><b>{inr(s.sellRate)}</b></div>
            <div><span>We sell at</span><b>{inr(s.buyRate)}</b></div>
            <div><span>Big order bonus</span><b>+{inr(s.tiers.at(-1).bonus)}</b></div>
          </div>
        )}
      </section>
      <section className="auth-form">{children}</section>
    </div>
  )
}

export function Login() {
  const [f, setF] = useState({ email: '', password: '' })
  const [busy, run] = useRun()
  const demo = useDb().settings?.demo
  const doLogin = async (email, password) => { const r = await run(() => login(email, password)); if (r) go(r.role === 'admin' ? 'admin' : 'home') }
  return (
    <AuthFrame>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); doLogin(f.email, f.password) }}>
        <h1>Log in</h1>
        <Field label="Email" id="li-email"><input id="li-email" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Password" id="li-pass"><input id="li-pass" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Btn busy={busy} className="primary wide">Log in</Btn>
        <p className="muted center">New here? <a href="#signup">Create an account</a></p>
        {demo && <div className="demo-box">
          <span>Demo accounts (hidden when SEED_DEMO=false)</span>
          <div className="row">
            <button type="button" className="btn ghost" onClick={() => doLogin('demo@ryvexcoins.com', 'demo123')}>User demo</button>
            <button type="button" className="btn ghost" onClick={() => doLogin('admin@ryvexcoins.com', 'admin123')}>Admin demo</button>
          </div>
        </div>}
      </form>
    </AuthFrame>
  )
}

export function Signup() {
  const ref = new URLSearchParams(location.search).get('ref') || ''
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', refCode: ref, agree: false })
  const [busy, run] = useRun()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    if (!f.agree) return run(async () => { throw new Error('Accept the terms to continue') })
    if (await run(() => signup(f), 'Welcome to RyvexCoins')) go('home')
  }
  return (
    <AuthFrame>
      <form className="card form" onSubmit={submit}>
        <h1>Create account</h1>
        <Field label="Full name" id="su-name"><input id="su-name" autoComplete="name" value={f.name} onChange={set('name')} /></Field>
        <Field label="Email" id="su-email"><input id="su-email" type="email" autoComplete="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Mobile number" id="su-phone"><div className="affix"><span>+91</span><input id="su-phone" inputMode="numeric" maxLength={10} autoComplete="tel-national" value={f.phone} onChange={set('phone')} /></div></Field>
        <Field label="Password" id="su-pass" hint="At least 6 characters"><input id="su-pass" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        <Field label="Referral code (optional)" id="su-ref"><input id="su-ref" value={f.refCode} onChange={set('refCode')} style={{ textTransform: 'uppercase' }} /></Field>
        <label className="check"><input id="su-agree" type="checkbox" checked={f.agree} onChange={set('agree')} /> I agree to the terms and the risk disclosure for virtual digital assets.</label>
        <Btn busy={busy} className="primary wide">Create account</Btn>
        <p className="muted center">Already registered? <a href="#login">Log in</a></p>
      </form>
    </AuthFrame>
  )
}

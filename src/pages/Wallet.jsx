import { useEffect, useState } from 'react'
import { createDeposit, createBuy, sellUsdt, withdrawInr, withdrawUsdt, effectiveSellRate } from '../store'
import { useDb, useRun, useToast, Field, PageHead, Icon, Btn, Modal, inr, usdt, copy, go, mask } from '../components/ui'

const TABS = [['sell', 'Sell'], ['buy', 'Buy'], ['deposit', 'Deposit'], ['withdraw', 'Withdraw INR'], ['withdraw-usdt', 'Withdraw USDT']]
function TradeTabs({ on }) {
  return <nav className="seg scroll" aria-label="Trade">{TABS.map(([r, l]) => <a key={r} href={'#' + r} className={on === r ? 'on' : ''}>{l}</a>)}</nav>
}

function Qr({ text, size = 168 }) {
  const [src, setSrc] = useState('')
  useEffect(() => { let live = true; import('qrcode').then((q) => (q.default || q).toDataURL(text, { margin: 1, width: size * 2 })).then((u) => live && setSrc(u)).catch(() => live && setSrc('')); return () => { live = false } }, [text, size])
  return src ? <img className="qr" src={src} width={size} height={size} alt="QR code" /> : <div className="qr" style={{ width: size, height: size }} />
}

function Networks({ value, onChange, list }) {
  return (
    <div className="pills" role="radiogroup" aria-label="Network">
      {list.map((n) => (
        <button type="button" key={n.id} role="radio" aria-checked={value === n.id} className={value === n.id ? 'pill on' : 'pill'} onClick={() => onChange(n.id)}>
          <b>{n.id}</b><span>Fee {n.fee} · {n.eta}</span>
        </button>
      ))}
    </div>
  )
}

function Summary({ rows }) {
  return <dl className="sum">{rows.map(([k, v, strong]) => <div key={k} className={strong ? 'strong' : ''}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

function KycGate({ me }) {
  if (me.kyc.status === 'approved') return null
  return <a href="#kyc" className="banner warn"><Icon n="shield" /><div><b>KYC needed to withdraw</b><span>{me.kyc.status === 'pending' ? 'Your documents are under review.' : 'Verify your PAN to unlock withdrawals.'}</span></div><Icon n="chevron" /></a>
}

export function Sell() {
  const { me, settings: s } = useDb()
  const [amt, setAmt] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, run] = useRun()
  const a = Number(amt) || 0
  const rate = effectiveSellRate(a), get = a * rate
  const next = [...s.tiers].sort((x, y) => x.min - y.min).find((t) => t.min > a)
  const submit = async () => {
    const r = await run(() => sellUsdt({ usdt: a }), (x) => `Sold. ${inr(x.inr)} added to your INR wallet`)
    setConfirm(false); if (r) setAmt('')
  }
  return (
    <div className="page narrow">
      <PageHead title="Sell USDT" sub="Rupees land in your INR wallet instantly." />
      <TradeTabs on="sell" />
      <div className="card form">
        <Field label="You sell" id="sell-amt" hint={`Available ${usdt(me.balances.usdt)} · minimum ${s.minSell} USDT`}>
          <div className="affix"><input id="sell-amt" inputMode="decimal" placeholder="0.00" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} /><span>USDT</span><button type="button" className="max" onClick={() => setAmt(String(me.balances.usdt))}>Max</button></div>
        </Field>
        <div className="presets">{[100, 500, 1000, 2000].map((v) => <button type="button" key={v} className="chip" onClick={() => setAmt(String(v))}>{v.toLocaleString('en-IN')}</button>)}</div>
        <div className="result"><span>You get</span><b>{inr(get)}</b><small>at {inr(rate)} per USDT</small></div>
        {next && a > 0 && <p className="hint-box">Sell {(next.min - a).toLocaleString('en-IN')} more USDT for {inr(s.sellRate + next.bonus)} per USDT.</p>}
        <Btn busy={busy} className="primary wide" disabled={!a} onClick={() => setConfirm(true)}>Sell {a ? usdt(a) : 'USDT'}</Btn>
      </div>
      <Modal open={confirm} title="Confirm sale" onClose={() => setConfirm(false)}>
        <Summary rows={[['You sell', usdt(a)], ['Rate', inr(rate)], ['You get', inr(get), true]]} />
        <p className="muted">The rate is locked when you confirm.</p>
        <Btn busy={busy} className="primary wide" onClick={submit}>Confirm sale</Btn>
      </Modal>
    </div>
  )
}

export function Buy() {
  const { settings: s } = useDb()
  const toast = useToast()
  const [amt, setAmt] = useState('')
  const [utr, setUtr] = useState('')
  const [busy, run] = useRun()
  const a = Number(amt) || 0, pay = Math.round(a * s.buyRate * 100) / 100
  const upi = `upi://pay?pa=${encodeURIComponent(s.upiId)}&pn=${encodeURIComponent(s.upiName || 'RyvexCoins')}&am=${pay.toFixed(2)}&cu=INR&tn=${encodeURIComponent('USDT order')}`
  const submit = async (e) => { e.preventDefault(); if (await run(() => createBuy({ usdt: a, utr }), 'Payment submitted. USDT is credited after we confirm it.')) { setAmt(''); setUtr(''); go('history') } }
  return (
    <div className="page narrow">
      <PageHead title="Buy USDT" sub={`Pay by UPI at ${inr(s.buyRate)} per USDT.`} />
      <TradeTabs on="buy" />
      <form className="card form" onSubmit={submit}>
        <Field label="You buy" id="buy-amt" hint={`Minimum ${s.minSell} USDT`}><div className="affix"><input id="buy-amt" inputMode="decimal" placeholder="0.00" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} /><span>USDT</span></div></Field>
        <div className="result"><span>You pay</span><b>{inr(pay)}</b><small>at {inr(s.buyRate)} per USDT</small></div>
        {a > 0 && (
          <div className="paybox">
            <Qr text={upi} size={150} />
            <div>
              <span className="lbl">Step 1 · Pay {inr(pay)} to</span>
              <div className="copyline"><code>{s.upiId}</code><button type="button" className="icon-btn" onClick={() => copy(s.upiId, toast)} aria-label="Copy UPI ID"><Icon n="copy" /></button></div>
              <a className="btn ghost small" href={upi}>Open UPI app</a>
              <p className="muted">Scan with any UPI app or tap the button on your phone.</p>
            </div>
          </div>
        )}
        <Field label="Step 2 · UTR / UPI reference number" id="buy-utr" hint="12 digits, shown in your UPI app after paying"><input id="buy-utr" inputMode="numeric" maxLength={12} value={utr} onChange={(e) => setUtr(e.target.value.replace(/\D/g, ''))} /></Field>
        <Btn busy={busy} className="primary wide" disabled={!a}>I have paid</Btn>
      </form>
    </div>
  )
}

export function Deposit() {
  const { settings: s } = useDb()
  const toast = useToast()
  const [net, setNet] = useState(s.networks[0].id)
  const [f, setF] = useState({ amount: '', txHash: '' })
  const [busy, run] = useRun()
  const n = s.networks.find((x) => x.id === net)
  const demo = n.address.startsWith('DEMO')
  const submit = async (e) => { e.preventDefault(); if (await run(() => createDeposit({ network: net, ...f }), 'Deposit submitted. We will credit it after confirmations.')) setF({ amount: '', txHash: '' }) }
  return (
    <div className="page narrow">
      <PageHead title="Deposit USDT" sub="Send USDT from any wallet or exchange." />
      <TradeTabs on="deposit" />
      <div className="card form">
        <span className="lbl">Network</span>
        <Networks value={net} onChange={setNet} list={s.networks} />
        <div className="paybox">
          <Qr text={n.address} />
          <div>
            <span className="lbl">Your {n.id} deposit address</span>
            <div className="copyline"><code>{n.address}</code><button type="button" className="icon-btn" onClick={() => copy(n.address, toast)} aria-label="Copy address"><Icon n="copy" /></button></div>
            {demo && <p className="warn-text">Demo address. Set your real wallet in Admin before going live.</p>}
            <p className="muted">Send only USDT on {n.name}. Other coins or networks will be lost.</p>
          </div>
        </div>
      </div>
      <form className="card form" onSubmit={submit}>
        <h2>After sending</h2>
        <Field label="Amount sent" id="dep-amt" hint={`Minimum ${s.minDeposit} USDT`}><div className="affix"><input id="dep-amt" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') })} /><span>USDT</span></div></Field>
        <Field label="Transaction hash (TxID)" id="dep-hash"><input id="dep-hash" value={f.txHash} onChange={(e) => setF({ ...f, txHash: e.target.value.trim() })} placeholder="Paste from your wallet" /></Field>
        <Btn busy={busy} className="primary wide">Submit deposit</Btn>
      </form>
    </div>
  )
}

export function WithdrawInr() {
  const { me, banks, settings: s } = useDb()
  const [f, setF] = useState({ amount: '', bankId: banks.find((b) => b.isDefault)?.id || banks[0]?.id || '', pin: '' })
  const [busy, run] = useRun()
  const submit = async (e) => { e.preventDefault(); if (await run(() => withdrawInr(f), 'Withdrawal requested')) setF({ ...f, amount: '', pin: '' }) }
  return (
    <div className="page narrow">
      <PageHead title="Withdraw INR" sub="To your bank account or UPI." />
      <TradeTabs on="withdraw" />
      <KycGate me={me} />
      <form className="card form" onSubmit={submit}>
        <Field label="Amount" id="wi-amt" hint={`Available ${inr(me.balances.inr)} · ${inr(s.minWithdrawInr)} to ${inr(s.maxWithdrawInr)} per request`}>
          <div className="affix"><span>₹</span><input id="wi-amt" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') })} /><button type="button" className="max" onClick={() => setF({ ...f, amount: String(Math.min(me.balances.inr, s.maxWithdrawInr)) })}>Max</button></div>
        </Field>
        <span className="lbl">Pay to</span>
        {banks.length ? (
          <div className="radios">
            {banks.map((b) => (
              <label key={b.id} className={'radio ' + (f.bankId === b.id ? 'on' : '')}>
                <input type="radio" name="wi-bank" checked={f.bankId === b.id} onChange={() => setF({ ...f, bankId: b.id })} />
                <Icon n={b.type === 'upi' ? 'wallet' : 'bank'} />
                <div><b>{b.type === 'upi' ? b.upi : `${b.bankName} ${mask(b.account)}`}</b><span>{b.holder}{b.type === 'bank' ? ' · ' + b.ifsc : ' · UPI'}</span></div>
              </label>
            ))}
          </div>
        ) : <a className="banner" href="#banks"><Icon n="plus" /><div><b>Add a payout account</b><span>Bank account or UPI ID</span></div></a>}
        <Field label="Transaction PIN" id="wi-pin"><input id="wi-pin" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} /></Field>
        <Btn busy={busy} className="primary wide" disabled={!banks.length}>Withdraw {Number(f.amount) ? inr(f.amount) : ''}</Btn>
        <p className="muted center">Payouts are usually sent within 30 minutes.</p>
      </form>
    </div>
  )
}

export function WithdrawUsdt() {
  const { me, settings: s } = useDb()
  const [f, setF] = useState({ network: s.networks[0].id, address: '', amount: '', pin: '' })
  const [busy, run] = useRun()
  const n = s.networks.find((x) => x.id === f.network), a = Number(f.amount) || 0
  const submit = async (e) => { e.preventDefault(); if (await run(() => withdrawUsdt(f), 'USDT withdrawal requested')) setF({ ...f, amount: '', pin: '' }) }
  return (
    <div className="page narrow">
      <PageHead title="Withdraw USDT" sub="Send USDT to an external wallet." />
      <TradeTabs on="withdraw-usdt" />
      <KycGate me={me} />
      <form className="card form" onSubmit={submit}>
        <span className="lbl">Network</span>
        <Networks value={f.network} onChange={(v) => setF({ ...f, network: v })} list={s.networks} />
        <Field label="Wallet address" id="wu-addr" hint="Double-check: crypto sent to a wrong address cannot be recovered"><input id="wu-addr" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value.trim() })} autoComplete="off" /></Field>
        <Field label="Amount" id="wu-amt" hint={`Available ${usdt(me.balances.usdt)}`}><div className="affix"><input id="wu-amt" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') })} /><span>USDT</span><button type="button" className="max" onClick={() => setF({ ...f, amount: String(Math.max(0, +(me.balances.usdt - n.fee).toFixed(2))) })}>Max</button></div></Field>
        <Summary rows={[['Network fee', usdt(n.fee)], ['Total deducted', usdt(a + n.fee), true]]} />
        <Field label="Transaction PIN" id="wu-pin"><input id="wu-pin" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} /></Field>
        <Btn busy={busy} className="primary wide">Withdraw USDT</Btn>
      </form>
    </div>
  )
}

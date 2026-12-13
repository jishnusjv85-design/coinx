import { useState } from 'react'
import { addBank, removeBank, setDefaultBank, submitKyc, updateProfile, changePassword, setPin, createTicket, replyTicket, closeTicket, logout } from '../store'
import { useDb, useRun, Field, PageHead, Icon, Btn, Modal, Status, Empty, mask, when, day, go } from '../components/ui'

// ---------- payout accounts ----------
export function Banks() {
  const { banks } = useDb()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ type: 'bank', holder: '', bankName: '', account: '', confirm: '', ifsc: '', upi: '' })
  const [busy, run] = useRun()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => { e.preventDefault(); if (await run(() => addBank(f), 'Payout account added')) { setOpen(false); setF({ ...f, holder: '', bankName: '', account: '', confirm: '', ifsc: '', upi: '' }) } }
  return (
    <div className="page narrow">
      <PageHead title="Payout accounts" sub="Where your INR withdrawals go. Up to 5." right={<button className="btn primary" onClick={() => setOpen(true)}><Icon n="plus" />Add</button>} />
      {banks.length ? (
        <ul className="cards">
          {banks.map((b) => (
            <li key={b.id} className="card bank">
              <Icon n={b.type === 'upi' ? 'wallet' : 'bank'} size={24} />
              <div className="grow"><b>{b.type === 'upi' ? b.upi : `${b.bankName} ${mask(b.account)}`}</b><span>{b.holder}{b.type === 'bank' ? ` · ${b.ifsc}` : ' · UPI'}</span></div>
              {b.isDefault ? <span className="badge completed">Default</span> : <button className="btn ghost small" onClick={() => run(() => setDefaultBank(b.id), 'Default updated')}>Make default</button>}
              <button className="icon-btn" aria-label="Remove" onClick={() => run(() => removeBank(b.id), 'Removed')}><Icon n="trash" /></button>
            </li>
          ))}
        </ul>
      ) : <div className="card"><Empty title="No payout accounts" body="Add a bank account or UPI ID to withdraw." action={<button className="btn primary" onClick={() => setOpen(true)}>Add account</button>} /></div>}
      <Modal open={open} title="Add payout account" onClose={() => setOpen(false)}>
        <form className="form" onSubmit={save}>
          <nav className="seg">{[['bank', 'Bank account'], ['upi', 'UPI ID']].map(([k, l]) => <button type="button" key={k} className={f.type === k ? 'on' : ''} onClick={() => setF({ ...f, type: k })}>{l}</button>)}</nav>
          <Field label="Account holder name" id="bk-holder"><input id="bk-holder" value={f.holder} onChange={set('holder')} /></Field>
          {f.type === 'upi' ? (
            <Field label="UPI ID" id="bk-upi"><input id="bk-upi" placeholder="name@okaxis" value={f.upi} onChange={set('upi')} /></Field>
          ) : (<>
            <Field label="Bank name" id="bk-name"><input id="bk-name" value={f.bankName} onChange={set('bankName')} /></Field>
            <Field label="Account number" id="bk-acc"><input id="bk-acc" inputMode="numeric" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Confirm account number" id="bk-acc2"><input id="bk-acc2" inputMode="numeric" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="IFSC" id="bk-ifsc"><input id="bk-ifsc" maxLength={11} style={{ textTransform: 'uppercase' }} value={f.ifsc} onChange={set('ifsc')} /></Field>
          </>)}
          <p className="muted">The name must match your KYC name.</p>
          <Btn busy={busy} className="primary wide">Save account</Btn>
        </form>
      </Modal>
    </div>
  )
}

// ---------- KYC ----------
export function Kyc() {
  const { me } = useDb()
  const k = me.kyc
  const [f, setF] = useState({ fullName: me.name, pan: '', dob: '', doc: '', docName: '' })
  const [busy, run] = useRun()
  const pick = (e) => {
    const file = e.target.files[0]; if (!file) return
    if (file.size > 2 * 1024 * 1024) { e.target.value = ''; return run(async () => { throw new Error('File must be under 2 MB') }) }
    const r = new FileReader(); r.onload = () => setF((x) => ({ ...x, doc: r.result, docName: file.name })); r.readAsDataURL(file)
  }
  const submit = async (e) => { e.preventDefault(); await run(() => submitKyc(f), 'KYC submitted for review') }
  return (
    <div className="page narrow">
      <PageHead title="KYC verification" sub="Required by law before withdrawals." right={<Status s={k.status} />} />
      {k.status === 'approved' && <div className="card ok-card"><Icon n="check" size={28} /><div><b>You're verified</b><span>{k.fullName} · PAN {mask(k.pan)}</span></div></div>}
      {k.status === 'pending' && <div className="card ok-card wait"><Icon n="shield" size={28} /><div><b>Under review</b><span>Usually done within a few hours. Submitted for {k.fullName}.</span></div></div>}
      {(k.status === 'none' || k.status === 'rejected') && (
        <form className="card form" onSubmit={submit}>
          {k.status === 'rejected' && <p className="err-box">Rejected{k.note ? `: ${k.note}` : ''}. Please submit again.</p>}
          <Field label="Name as on PAN" id="kyc-name"><input id="kyc-name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="PAN" id="kyc-pan"><input id="kyc-pan" maxLength={10} style={{ textTransform: 'uppercase' }} value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value })} /></Field>
          <Field label="Date of birth" id="kyc-dob"><input id="kyc-dob" type="date" value={f.dob} onChange={(e) => setF({ ...f, dob: e.target.value })} /></Field>
          <Field label="Photo of PAN card" id="kyc-doc" hint="JPG, PNG, WEBP or PDF, under 2 MB"><input id="kyc-doc" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={pick} /></Field>
          <Btn busy={busy} className="primary wide">Submit for review</Btn>
        </form>
      )}
    </div>
  )
}

// ---------- profile ----------
export function Profile() {
  const { me } = useDb()
  const [p, setP] = useState({ name: me.name, phone: me.phone })
  const [pw, setPw] = useState({ old: '', next: '' })
  const [pin, setPinF] = useState({ pin: '', password: '' })
  const [b1, run1] = useRun(), [b2, run2] = useRun(), [b3, run3] = useRun()
  return (
    <div className="page narrow">
      <PageHead title="Profile" sub={`${me.email} · member since ${day(me.createdAt)}`} />
      <form className="card form" onSubmit={(e) => { e.preventDefault(); run1(() => updateProfile(p), 'Profile saved') }}>
        <h2>Your details</h2>
        <Field label="Name" id="pf-name"><input id="pf-name" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
        <Field label="Mobile" id="pf-phone"><div className="affix"><span>+91</span><input id="pf-phone" inputMode="numeric" maxLength={10} value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value.replace(/\D/g, '') })} /></div></Field>
        <Btn busy={b1}>Save</Btn>
      </form>
      <form className="card form" onSubmit={async (e) => { e.preventDefault(); if (await run2(() => setPin(pin.pin, pin.password), 'Transaction PIN saved')) setPinF({ pin: '', password: '' }) }}>
        <h2>{me.hasPin ? 'Change transaction PIN' : 'Set transaction PIN'}</h2>
        <Field label="New 4-digit PIN" id="pf-pin"><input id="pf-pin" type="password" inputMode="numeric" maxLength={4} value={pin.pin} onChange={(e) => setPinF({ ...pin, pin: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Account password" id="pf-pinpw"><input id="pf-pinpw" type="password" autoComplete="current-password" value={pin.password} onChange={(e) => setPinF({ ...pin, password: e.target.value })} /></Field>
        <Btn busy={b2}>Save PIN</Btn>
      </form>
      <form className="card form" onSubmit={async (e) => { e.preventDefault(); if (await run3(() => changePassword(pw.old, pw.next), 'Password changed')) setPw({ old: '', next: '' }) }}>
        <h2>Change password</h2>
        <Field label="Current password" id="pf-old"><input id="pf-old" type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} /></Field>
        <Field label="New password" id="pf-new"><input id="pf-new" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
        <Btn busy={b3}>Change password</Btn>
      </form>
      <div className="links card">
        <a href="#banks"><Icon n="bank" />Payout accounts<Icon n="chevron" /></a>
        <a href="#kyc"><Icon n="shield" />KYC<Status s={me.kyc.status} /></a>
        <a href="#support"><Icon n="help" />Help and support<Icon n="chevron" /></a>
        <button onClick={async () => { await logout(); go('login') }}><Icon n="out" />Log out</button>
      </div>
    </div>
  )
}

// ---------- support ----------
const FAQ = [
  ['How long do INR withdrawals take?', 'Most payouts reach your bank or UPI within 30 minutes during working hours.'],
  ['When is my USDT deposit credited?', 'After the network confirms it and our team checks the transaction hash, usually within 10 minutes.'],
  ['Why do I need KYC?', 'Indian law requires identity checks for virtual digital asset services before withdrawals.'],
  ['How is the sell rate decided?', 'The rate shown on Home is updated by our desk through the day. Bigger orders get a higher rate.'],
  ['I forgot my transaction PIN', 'Set a new one from Profile using your account password.'],
]
export function Support() {
  const { tickets } = useDb()
  const [f, setF] = useState({ subject: '', message: '' })
  const [open, setOpen] = useState(null)
  const [reply, setReply] = useState('')
  const [busy, run] = useRun()
  const k = tickets.find((t) => t.id === open)
  return (
    <div className="page">
      <PageHead title="Help and support" />
      <div className="grid2">
        <section className="card">
          <h2>Common questions</h2>
          {FAQ.map(([q, a]) => <details key={q} className="faq"><summary>{q}</summary><p>{a}</p></details>)}
        </section>
        <div className="stack-col">
          <form className="card form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => createTicket(f), 'Ticket created')) setF({ subject: '', message: '' }) }}>
            <h2>Raise a ticket</h2>
            <Field label="Subject" id="tk-sub"><input id="tk-sub" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
            <Field label="Message" id="tk-msg" hint="Include the transaction reference if there is one"><textarea id="tk-msg" rows={4} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
            <Btn busy={busy}>Send</Btn>
          </form>
          <section className="card">
            <h2>Your tickets</h2>
            {tickets.length ? <ul className="list">{tickets.map((t) => <li key={t.id}><button onClick={() => setOpen(t.id)}><div><b>{t.subject}</b><span>{when(t.createdAt)} · {t.replies.length} messages</span></div><Status s={t.status} /></button></li>)}</ul> : <Empty title="No tickets" />}
          </section>
        </div>
      </div>
      <Modal open={!!k} title={k?.subject} onClose={() => setOpen(null)}>
        {k && (<>
          <div className="thread">{k.replies.map((r, i) => <div key={i} className={'msg ' + r.from}><p>{r.text}</p><span>{r.from === 'admin' ? 'Support' : 'You'} · {when(r.at)}</span></div>)}</div>
          {k.status !== 'closed' && (
            <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => replyTicket(k.id, reply))) setReply('') }}>
              <textarea id="tk-reply" aria-label="Reply" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
              <div className="row"><Btn busy={busy}>Reply</Btn><button type="button" className="btn ghost" onClick={() => run(() => closeTicket(k.id), 'Ticket closed')}>Close ticket</button></div>
            </form>
          )}
        </>)}
      </Modal>
    </div>
  )
}

export function Notices() {
  const { notices } = useDb()
  return (
    <div className="page narrow">
      <PageHead title="Notices" />
      {notices.length ? notices.map((n) => <article key={n.id} className="card notice"><span className="muted">{day(n.createdAt)}</span><h2>{n.title}</h2><p>{n.body}</p></article>) : <div className="card"><Empty title="No notices" /></div>}
    </div>
  )
}

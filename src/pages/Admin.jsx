import { useState } from 'react'
import { approveTxn, rejectTxn, reviewKyc, updateSettings, setFrozen, adjustBalance, addNotice, deleteNotice, replyTicket, closeTicket, kycDocUrl } from '../store'
import { useDb, useRun, Field, PageHead, Btn, Modal, Status, Empty, TX_LABEL, inr, usdt, when, day, mask } from '../components/ui'
import { TxDetail } from './History'

const TABS = [['queue', 'Approvals'], ['kyc', 'KYC'], ['users', 'Users'], ['rates', 'Rates & settings'], ['notices', 'Notices'], ['tickets', 'Tickets'], ['ledger', 'All transactions']]

export default function Admin() {
  const { admin: A } = useDb()
  const [tab, setTab] = useState('queue')
  const kycQ = A.users.filter((u) => u.kyc.status === 'pending')
  const openT = A.tickets.filter((t) => t.status === 'open')
  const badge = { queue: A.pending.length, kyc: kycQ.length, tickets: openT.length }
  const st = A.stats
  return (
    <div className="page">
      <PageHead title="Admin console" sub={A.settings.maintenance ? 'Maintenance mode is ON: users cannot trade.' : 'Live'} />
      <section className="kpis">
        {[['Users', st.users, `+${st.newToday} today`], ['Sold, 24h', usdt(st.sold24h)], ['Paid out, 24h', inr(st.paid24h)], ['USDT owed to users', usdt(st.usdtHeld)], ['INR owed to users', inr(st.inrHeld)], ['Waiting for you', A.pending.length + kycQ.length + openT.length, 'approvals, KYC, tickets']].map(([k, v, s]) => (
          <div key={k} className="kpi"><span>{k}</span><b>{v}</b>{s && <small>{s}</small>}</div>
        ))}
      </section>
      <nav className="seg scroll">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{badge[k] ? <span className="count">{badge[k]}</span> : null}</button>)}</nav>
      {tab === 'queue' && <Queue list={A.pending} />}
      {tab === 'kyc' && <KycQueue list={kycQ} />}
      {tab === 'users' && <Users users={A.users} />}
      {tab === 'rates' && <Rates s={A.settings} />}
      {tab === 'notices' && <NoticeAdmin />}
      {tab === 'tickets' && <Tickets list={A.tickets} />}
      {tab === 'ledger' && <Ledger list={A.recent} />}
    </div>
  )
}

function Queue({ list }) {
  const [busy, run] = useRun()
  const [ref, setRef] = useState({})
  const [rej, setRej] = useState(null)
  const [note, setNote] = useState('')
  if (!list.length) return <div className="card"><Empty title="All caught up" body="No deposits, payments or withdrawals waiting." /></div>
  const what = (t) => ({
    deposit: `Check ${usdt(t.usdt)} arrived on ${t.network}. Hash ${t.txHash}`,
    buy: `Check ${inr(t.inr)} received by UPI. UTR ${t.utr}. Credits ${usdt(t.usdt)}`,
    withdraw_inr: `Send ${inr(t.inr)} to ${t.bank?.upi || `${t.bank?.bankName} ${t.bank?.account} · ${t.bank?.ifsc}`} (${t.bank?.holder})`,
    withdraw_usdt: `Send ${usdt(t.usdt)} on ${t.network} to ${t.address}`,
  }[t.type])
  return (
    <div className="queue">
      {list.map((t) => (
        <article key={t.id} className="card q">
          <div className="q-h"><b>{TX_LABEL[t.type]}</b><span className="muted">{t.userName} · {when(t.createdAt)}</span></div>
          <p className="q-what">{what(t)}</p>
          {(t.type === 'withdraw_inr' || t.type === 'withdraw_usdt') && (
            <Field label={t.type === 'withdraw_inr' ? 'Payout UTR (optional)' : 'Outgoing tx hash (optional)'} id={'ref-' + t.id}>
              <input id={'ref-' + t.id} value={ref[t.id] || ''} onChange={(e) => setRef({ ...ref, [t.id]: e.target.value })} />
            </Field>
          )}
          <div className="row">
            <Btn busy={busy} onClick={() => run(() => approveTxn(t.id, ref[t.id]), 'Approved')}>{t.type.startsWith('withdraw') ? 'Mark as paid' : 'Approve and credit'}</Btn>
            <button className="btn ghost danger" onClick={() => { setRej(t); setNote('') }}>Reject</button>
          </div>
        </article>
      ))}
      <Modal open={!!rej} title="Reject request" onClose={() => setRej(null)}>
        <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => rejectTxn(rej.id, note), 'Rejected')) setRej(null) }}>
          <p className="muted">{rej?.type?.startsWith('withdraw') ? 'The amount goes back to the user’s balance.' : 'Nothing is credited.'}</p>
          <Field label="Reason shown to the user" id="rej-note"><input id="rej-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Hash not found on chain" /></Field>
          <Btn busy={busy} className="primary danger wide">Reject</Btn>
        </form>
      </Modal>
    </div>
  )
}

function KycQueue({ list }) {
  const [busy, run] = useRun()
  const [note, setNote] = useState({})
  if (!list.length) return <div className="card"><Empty title="No KYC waiting" /></div>
  return (
    <div className="queue">
      {list.map((u) => (
        <article key={u.id} className="card q">
          <div className="q-h"><b>{u.kyc.fullName}</b><span className="muted">{u.email}</span></div>
          <dl className="sum"><div><dt>PAN</dt><dd><code>{u.kyc.pan}</code></dd></div><div><dt>Date of birth</dt><dd>{u.kyc.dob}</dd></div><div><dt>Account name</dt><dd>{u.name}</dd></div>
            <div><dt>Document</dt><dd>{u.kyc.file ? <a href={kycDocUrl(u.id)} target="_blank" rel="noreferrer">Open {u.kyc.docName}</a> : u.kyc.docName}</dd></div></dl>
          <Field label="Note (shown if rejected)" id={'kn-' + u.id}><input id={'kn-' + u.id} value={note[u.id] || ''} onChange={(e) => setNote({ ...note, [u.id]: e.target.value })} /></Field>
          <div className="row">
            <Btn busy={busy} onClick={() => run(() => reviewKyc(u.id, true), 'KYC approved')}>Approve</Btn>
            <button className="btn ghost danger" onClick={() => run(() => reviewKyc(u.id, false, note[u.id] || 'Document unclear'), 'KYC rejected')}>Reject</button>
          </div>
        </article>
      ))}
    </div>
  )
}

function Users({ users }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [adj, setAdj] = useState({ asset: 'usdt', delta: '', reason: '' })
  const [busy, run] = useRun()
  const qq = q.trim().toLowerCase()
  const list = users.filter((u) => !qq || [u.name, u.email, u.phone, u.refCode].some((v) => v?.toLowerCase().includes(qq)))
  const u = users.find((x) => x.id === sel)
  const refBy = u?.referredBy && users.find((x) => x.id === u.referredBy)
  return (
    <section className="card">
      <div className="card-h"><input id="us-q" type="search" placeholder="Search name, email, phone, code" value={q} onChange={(e) => setQ(e.target.value)} /><span className="muted">{list.length} users</span></div>
      <div className="scroll">
        <table className="tbl stack">
          <thead><tr><th>User</th><th>KYC</th><th className="num">USDT</th><th className="num">INR</th><th>Joined</th><th /></tr></thead>
          <tbody>{list.slice(0, 200).map((x) => (
            <tr key={x.id}>
              <td><b>{x.name}</b>{x.role === 'admin' && <span className="badge">admin</span>}{x.frozen && <span className="badge rejected">on hold</span>}<br /><span className="muted">{x.email}</span></td>
              <td><Status s={x.kyc.status} /></td><td className="num">{x.balances.usdt.toFixed(2)}</td><td className="num">{inr(x.balances.inr)}</td><td>{day(x.createdAt)}</td>
              <td><button className="btn ghost small" onClick={() => setSel(x.id)}>Manage</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <Modal open={!!u} title={u?.name} onClose={() => setSel(null)}>
        {u && (<>
          <dl className="sum">
            <div><dt>Email</dt><dd>{u.email}</dd></div><div><dt>Phone</dt><dd>{u.phone}</dd></div><div><dt>Referral code</dt><dd><code>{u.refCode}</code></dd></div>
            <div><dt>Referred by</dt><dd>{refBy ? refBy.name : '—'}</dd></div><div><dt>Balances</dt><dd>{usdt(u.balances.usdt)} · {inr(u.balances.inr)}</dd></div>
            <div><dt>KYC</dt><dd><Status s={u.kyc.status} /> {u.kyc.pan ? 'PAN ' + mask(u.kyc.pan) : ''}</dd></div>
          </dl>
          {u.role !== 'admin' && <Btn busy={busy} className={u.frozen ? 'primary' : 'ghost danger'} onClick={() => run(() => setFrozen(u.id, !u.frozen), u.frozen ? 'Account released' : 'Account put on hold')}>{u.frozen ? 'Release hold' : 'Put account on hold'}</Btn>}
          <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => adjustBalance(u.id, adj.asset, adj.delta, adj.reason), 'Balance adjusted')) setAdj({ ...adj, delta: '', reason: '' }) }}>
            <h3>Adjust balance</h3>
            <div className="row">
              <select id="adj-asset" aria-label="Asset" value={adj.asset} onChange={(e) => setAdj({ ...adj, asset: e.target.value })}><option value="usdt">USDT</option><option value="inr">INR</option></select>
              <input id="adj-delta" aria-label="Amount" placeholder="+100 or -50" value={adj.delta} onChange={(e) => setAdj({ ...adj, delta: e.target.value })} />
            </div>
            <input id="adj-reason" aria-label="Reason" placeholder="Reason (kept in the ledger)" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} />
            <Btn busy={busy}>Apply</Btn>
          </form>
        </>)}
      </Modal>
    </section>
  )
}

function Rates({ s }) {
  const [f, setF] = useState(() => JSON.parse(JSON.stringify(s)))
  const [busy, run] = useRun()
  const n = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }), inputMode: 'decimal', id: 'st-' + k })
  const save = (e) => { e.preventDefault(); run(() => updateSettings(f), 'Settings saved. Users see them on their next refresh.') }
  return (
    <form className="settings" onSubmit={save}>
      <section className="card form">
        <h2>Rates</h2>
        <div className="row2">
          <Field label="We buy USDT at (₹)" id="st-sellRate" hint="Users sell to you"><input {...n('sellRate')} /></Field>
          <Field label="We sell USDT at (₹)" id="st-buyRate" hint="Users buy from you"><input {...n('buyRate')} /></Field>
        </div>
        <span className="lbl">Volume bonus on the sell rate</span>
        {f.tiers.map((t, i) => (
          <div className="row2" key={i}>
            <input aria-label="From USDT" id={'tier-min-' + i} value={t.min} onChange={(e) => setF({ ...f, tiers: f.tiers.map((x, j) => j === i ? { ...x, min: e.target.value } : x) })} />
            <input aria-label="Bonus ₹" id={'tier-bonus-' + i} value={t.bonus} onChange={(e) => setF({ ...f, tiers: f.tiers.map((x, j) => j === i ? { ...x, bonus: e.target.value } : x) })} />
          </div>
        ))}
        <p className="muted">Left: order size from (USDT). Right: extra ₹ per USDT.</p>
      </section>
      <section className="card form">
        <h2>Limits and commission</h2>
        <div className="row2">
          <Field label="Min deposit (USDT)" id="st-minDeposit"><input {...n('minDeposit')} /></Field>
          <Field label="Min order (USDT)" id="st-minSell"><input {...n('minSell')} /></Field>
          <Field label="Min INR withdrawal" id="st-minWithdrawInr"><input {...n('minWithdrawInr')} /></Field>
          <Field label="Max INR withdrawal" id="st-maxWithdrawInr"><input {...n('maxWithdrawInr')} /></Field>
          <Field label="Level 1 commission %" id="st-l1"><input id="st-l1" inputMode="decimal" value={f.commission.l1} onChange={(e) => setF({ ...f, commission: { ...f.commission, l1: e.target.value } })} /></Field>
          <Field label="Level 2 commission %" id="st-l2"><input id="st-l2" inputMode="decimal" value={f.commission.l2} onChange={(e) => setF({ ...f, commission: { ...f.commission, l2: e.target.value } })} /></Field>
        </div>
      </section>
      <section className="card form">
        <h2>Payment details</h2>
        <Field label="UPI ID for buy orders" id="st-upi"><input id="st-upi" value={f.upiId} onChange={(e) => setF({ ...f, upiId: e.target.value })} /></Field>
        {f.networks.map((nw, i) => (
          <div key={nw.id} className="row2">
            <Field label={`${nw.id} deposit address`} id={'nw-a-' + nw.id}><input id={'nw-a-' + nw.id} value={nw.address} onChange={(e) => setF({ ...f, networks: f.networks.map((x, j) => j === i ? { ...x, address: e.target.value } : x) })} /></Field>
            <Field label="Withdrawal fee (USDT)" id={'nw-f-' + nw.id}><input id={'nw-f-' + nw.id} inputMode="decimal" value={nw.fee} onChange={(e) => setF({ ...f, networks: f.networks.map((x, j) => j === i ? { ...x, fee: e.target.value } : x) })} /></Field>
          </div>
        ))}
        <label className="check"><input id="st-maint" type="checkbox" checked={f.maintenance} onChange={(e) => setF({ ...f, maintenance: e.target.checked })} /> Maintenance mode (pause all user trading)</label>
      </section>
      <div className="save-bar"><Btn busy={busy}>Save settings</Btn></div>
    </form>
  )
}

function NoticeAdmin() {
  const { notices } = useDb()
  const [f, setF] = useState({ title: '', body: '' })
  const [busy, run] = useRun()
  return (
    <div className="grid2">
      <form className="card form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => addNotice(f.title, f.body), 'Notice published')) setF({ title: '', body: '' }) }}>
        <h2>New notice</h2>
        <Field label="Title" id="nt-t"><input id="nt-t" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Message" id="nt-b"><textarea id="nt-b" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <Btn busy={busy}>Publish</Btn>
      </form>
      <section className="card">
        <h2>Published</h2>
        <ul className="list">{notices.map((n) => <li key={n.id}><div><b>{n.title}</b><span>{day(n.createdAt)}</span></div><button className="btn ghost small danger" onClick={() => run(() => deleteNotice(n.id), 'Deleted')}>Delete</button></li>)}</ul>
      </section>
    </div>
  )
}

function Tickets({ list }) {
  const [open, setOpen] = useState(null)
  const [text, setText] = useState('')
  const [busy, run] = useRun()
  const k = list.find((t) => t.id === open)
  return (
    <section className="card">
      {list.length ? <ul className="list">{list.map((t) => <li key={t.id}><button onClick={() => setOpen(t.id)}><div><b>{t.subject}</b><span>{t.userName} · {when(t.createdAt)}</span></div><Status s={t.status} /></button></li>)}</ul> : <Empty title="No tickets" />}
      <Modal open={!!k} title={k?.subject} onClose={() => setOpen(null)}>
        {k && (<>
          <div className="thread">{k.replies.map((r, i) => <div key={i} className={'msg ' + (r.from === 'admin' ? 'user' : 'admin')}><p>{r.text}</p><span>{r.from === 'admin' ? 'Support' : k.userName} · {when(r.at)}</span></div>)}</div>
          <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => replyTicket(k.id, text), 'Reply sent')) setText('') }}>
            <textarea id="at-reply" aria-label="Reply" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="row"><Btn busy={busy}>Reply</Btn>{k.status !== 'closed' && <button type="button" className="btn ghost" onClick={() => run(() => closeTicket(k.id), 'Closed')}>Close</button>}</div>
          </form>
        </>)}
      </Modal>
    </section>
  )
}

function Ledger({ list }) {
  const [open, setOpen] = useState(null)
  return (
    <section className="card">
      <div className="scroll">
        <table className="tbl stack">
          <thead><tr><th>When</th><th>User</th><th>Type</th><th className="num">USDT</th><th className="num">INR</th><th>Status</th></tr></thead>
          <tbody>{list.map((t) => (
            <tr key={t.id} className="click" onClick={() => setOpen(t)}><td>{when(t.createdAt)}</td><td>{t.userName}</td><td>{TX_LABEL[t.type]}</td><td className="num">{t.usdt != null ? t.usdt.toFixed(2) : ''}</td><td className="num">{t.inr != null ? inr(t.inr) : ''}</td><td><Status s={t.status} /></td></tr>
          ))}</tbody>
        </table>
      </div>
      <TxDetail t={open} onClose={() => setOpen(null)} />
    </section>
  )
}

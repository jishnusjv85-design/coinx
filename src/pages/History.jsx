import { useState } from 'react'
import { useDb, PageHead, Empty, Modal, Status, TX_LABEL, inr, usdt, when } from '../components/ui'
import { TxRow } from './Home'

const TYPES = [['all', 'All'], ['sell', 'Sell'], ['buy', 'Buy'], ['deposit', 'Deposits'], ['withdraw_inr', 'INR out'], ['withdraw_usdt', 'USDT out'], ['commission', 'Commission']]

export function TxDetail({ t, onClose }) {
  if (!t) return null
  const rows = [
    ['Status', <Status s={t.status} />], ['Created', when(t.createdAt)], t.updatedAt !== t.createdAt && ['Updated', when(t.updatedAt)],
    t.usdt != null && ['USDT', usdt(t.usdt)], t.fee != null && ['Network fee', usdt(t.fee)], t.rate && ['Rate', inr(t.rate)], t.inr != null && ['INR', inr(t.inr)],
    t.network && ['Network', t.network], t.address && ['To address', <code>{t.address}</code>], t.txHash && ['Tx hash', <code>{t.txHash}</code>], t.utr && ['UTR', <code>{t.utr}</code>],
    t.bank && ['Payout to', t.bank.upi || `${t.bank.bankName} · ${t.bank.account} · ${t.bank.ifsc}`], t.note && ['Note', t.note], ['Reference', <code>{t.id}</code>],
  ].filter(Boolean)
  return (
    <Modal open title={TX_LABEL[t.type]} onClose={onClose}>
      <dl className="sum">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </Modal>
  )
}

export default function History() {
  const { txns } = useDb()
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const qq = q.trim().toLowerCase()
  const list = txns.filter((t) => (type === 'all' || t.type === type) && (status === 'all' || t.status === status) &&
    (!qq || [t.id, t.txHash, t.utr, t.note, t.network, String(t.usdt), String(t.inr)].some((v) => v && String(v).toLowerCase().includes(qq))))
  return (
    <div className="page">
      <PageHead title="History" sub={`${txns.length} transactions`} />
      <div className="filters">
        <nav className="seg scroll">{TYPES.map(([k, l]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>)}</nav>
        <div className="row">
          <select id="h-status" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">Any status</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="rejected">Rejected</option>
          </select>
          <input id="h-q" type="search" placeholder="Search hash, UTR, amount" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <section className="card">
        {list.length ? (
          <ul className="txs">{list.map((t) => <TxRow key={t.id} t={t} onClick={() => setOpen(t)} />)}</ul>
        ) : <Empty title="Nothing matches" body="Try another filter." />}
      </section>
      <TxDetail t={open} onClose={() => setOpen(null)} />
    </div>
  )
}

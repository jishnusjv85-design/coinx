import { useDb, inr, usdt, when, Icon, Status, TX_LABEL, Empty } from '../components/ui'
import RateChart from '../components/RateChart'

const ACTIONS = [['sell', 'Sell USDT', 'swap'], ['buy', 'Buy USDT', 'cart'], ['deposit', 'Deposit', 'down'], ['withdraw', 'Withdraw', 'up']]

export function TxRow({ t, admin, onClick }) {
  const plus = ['deposit', 'buy', 'commission'].includes(t.type)
  const main = t.type === 'sell' ? `+${inr(t.inr)}` : t.usdt != null && t.type !== 'withdraw_inr' ? `${plus ? '+' : '−'}${usdt(t.usdt)}` : `${plus ? '+' : '−'}${inr(t.inr)}`
  const sub = t.type === 'sell' ? `${usdt(t.usdt)} at ${inr(t.rate)}` : t.type === 'buy' ? `Paid ${inr(t.inr)}` : t.network ? t.network : t.bank ? (t.bank.upi || `${t.bank.bankName} ${String(t.bank.account).slice(-4)}`) : t.note || ''
  return (
    <li className={'tx' + (onClick ? ' click' : '')} {...(onClick ? { onClick, role: 'button', tabIndex: 0, onKeyDown: (e) => e.key === 'Enter' && onClick() } : {})}>
      <span className={'tx-ic ' + t.type}><Icon n={{ deposit: 'down', buy: 'cart', sell: 'swap', withdraw_inr: 'up', withdraw_usdt: 'up', commission: 'team', adjust: 'admin' }[t.type]} /></span>
      <div className="tx-m">
        <b>{admin ? `${t.userName} · ` : ''}{TX_LABEL[t.type]}</b>
        <span>{when(t.createdAt)}{sub ? ' · ' + sub : ''}</span>
      </div>
      <div className="tx-r">
        <b className={t.status === 'rejected' ? 'strike' : plus || t.type === 'sell' ? 'pos' : ''}>{main}</b>
        <Status s={t.status} />
      </div>
    </li>
  )
}

export default function Home() {
  const db = useDb()
  const { me, settings: s, txns, rateHistory, notices } = db
  const total = me.balances.inr + me.balances.usdt * s.sellRate
  const pending = txns.filter((t) => t.status === 'pending')
  const first = rateHistory[0]?.rate, change = first ? s.sellRate - first : 0
  return (
    <div className="page">
      <section className="hero">
        <div className="bal">
          <p className="hi">Hi {me.name.split(' ')[0]}</p>
          <span className="lbl">Total value</span>
          <div className="big">{inr(total)}</div>
          <div className="bal-split">
            <div><span>USDT</span><b>{usdt(me.balances.usdt)}</b></div>
            <div><span>INR wallet</span><b>{inr(me.balances.inr)}</b></div>
          </div>
          <div className="acts">
            {ACTIONS.map(([r, l, ic]) => <a key={r} href={'#' + r} className="act"><span><Icon n={ic} /></span>{l}</a>)}
          </div>
        </div>
        <div className="card rate-card">
          <div className="rate-h">
            <div><span className="lbl">We buy USDT at</span><div className="rate">{inr(s.sellRate)}</div></div>
            <div className="rate-side"><span className={change >= 0 ? 'pos' : 'neg'}>{change >= 0 ? '▲' : '▼'} {inr(Math.abs(change))}</span><span className="muted">in 30 days</span></div>
          </div>
          <RateChart data={rateHistory} />
          <div className="tiers">
            {s.tiers.map((t) => <div key={t.min}><span>{t.min ? `${t.min.toLocaleString('en-IN')}+ USDT` : 'Any amount'}</span><b>{inr(s.sellRate + t.bonus)}</b></div>)}
          </div>
        </div>
      </section>

      {me.kyc.status !== 'approved' && (
        <a href="#kyc" className="banner"><Icon n="shield" /><div><b>{me.kyc.status === 'pending' ? 'KYC under review' : 'Verify your identity'}</b><span>{me.kyc.status === 'pending' ? 'We will notify you once it is approved.' : 'KYC is needed before you can withdraw.'}</span></div><Icon n="chevron" /></a>
      )}
      {!me.hasPin && <a href="#profile" className="banner"><Icon n="shield" /><div><b>Set a transaction PIN</b><span>Every withdrawal asks for it.</span></div><Icon n="chevron" /></a>}

      <div className="grid2">
        <section className="card">
          <div className="card-h"><h2>Recent activity</h2><a href="#history">See all</a></div>
          {txns.length ? <ul className="txs">{txns.slice(0, 6).map((t) => <TxRow key={t.id} t={t} />)}</ul> : <Empty title="No transactions yet" body="Deposit USDT to get started." action={<a className="btn primary" href="#deposit">Deposit USDT</a>} />}
        </section>
        <div className="stack-col">
          {pending.length > 0 && (
            <section className="card">
              <div className="card-h"><h2>In progress</h2><span className="count">{pending.length}</span></div>
              <ul className="txs">{pending.slice(0, 3).map((t) => <TxRow key={t.id} t={t} />)}</ul>
            </section>
          )}
          <a href="#team" className="card refer">
            <div><h2>Invite and earn</h2><p>Get {s.commission.l1}% of every sale your friends make, and {s.commission.l2}% from their invites.</p><span className="code">{me.refCode}</span></div>
            <Icon n="chevron" />
          </a>
          {notices[0] && (
            <section className="card notice">
              <div className="card-h"><h2>Notice</h2><a href="#notices">All</a></div>
              <b>{notices[0].title}</b><p>{notices[0].body}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

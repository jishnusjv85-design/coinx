import { useState } from 'react'
import { useDb, useToast, PageHead, Icon, Empty, copy, inr, usdt, day } from '../components/ui'

export default function Team() {
  const { me, team, settings: s } = useDb()
  const toast = useToast()
  const [lv, setLv] = useState('l1')
  const link = `${location.origin}${location.pathname}?ref=${me.refCode}#signup`
  const list = team[lv]
  const totalVol = [...team.l1, ...team.l2].reduce((a, m) => a + m.volume, 0)
  const msg = `Sell USDT at the best rate on RyvexCoins. Join with my code ${me.refCode}: ${link}`
  return (
    <div className="page">
      <PageHead title="Refer and earn" sub={`${s.commission.l1}% of your friends' sales, ${s.commission.l2}% from their invites. Paid instantly to your INR wallet.`} />
      <section className="ref-hero">
        <div>
          <span className="lbl">Your referral code</span>
          <div className="refcode">{me.refCode}<button className="icon-btn" onClick={() => copy(me.refCode, toast)} aria-label="Copy code"><Icon n="copy" /></button></div>
          <div className="copyline"><code>{link}</code><button className="icon-btn" onClick={() => copy(link, toast)} aria-label="Copy link"><Icon n="copy" /></button></div>
          <div className="row">
            <a className="btn primary" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
            <a className="btn ghost" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('Sell USDT on RyvexCoins')}`} target="_blank" rel="noreferrer">Telegram</a>
          </div>
        </div>
        <div className="ref-stats">
          <div><span>Total earned</span><b>{inr(team.earned.l1 + team.earned.l2)}</b></div>
          <div><span>Team members</span><b>{team.l1.length + team.l2.length}</b></div>
          <div><span>Team sell volume</span><b>{usdt(totalVol)}</b></div>
          <div><span>Level 1 · Level 2</span><b>{inr(team.earned.l1)} · {inr(team.earned.l2)}</b></div>
        </div>
      </section>
      <section className="card">
        <div className="card-h">
          <nav className="seg">{[['l1', `Level 1 (${team.l1.length})`], ['l2', `Level 2 (${team.l2.length})`]].map(([k, l]) => <button key={k} className={lv === k ? 'on' : ''} onClick={() => setLv(k)}>{l}</button>)}</nav>
        </div>
        {list.length ? (
          <div className="scroll">
            <table className="tbl stack">
              <thead><tr><th>Member</th><th>Joined</th><th className="num">Sold</th><th className="num">You earned</th></tr></thead>
              <tbody>{list.map((m) => (
                <tr key={m.id}><td><b>{m.name}</b></td><td>{day(m.joined)}</td><td className="num">{usdt(m.volume)}</td><td className="num">{inr(m.volume * s.sellRate * (lv === 'l1' ? s.commission.l1 : s.commission.l2) / 100)}</td></tr>
              ))}</tbody>
            </table>
            <p className="muted small">"You earned" is estimated at today's rate.</p>
          </div>
        ) : <Empty title={lv === 'l1' ? 'No invites yet' : 'No level 2 members yet'} body="Share your link to start earning." />}
      </section>
    </div>
  )
}

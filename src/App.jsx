import { lazy, Suspense } from 'react'
import { useDb, useRoute, Wordmark, CoinMark, Icon, go } from './components/ui'
import { currentUser, logout } from './store'
import { Login, Signup } from './pages/Auth'
import Home from './pages/Home'
import { Deposit, Buy, Sell, WithdrawInr, WithdrawUsdt } from './pages/Wallet'
import History from './pages/History'
import Team from './pages/Team'
import { Banks, Kyc, Profile, Support, Notices } from './pages/Account'

const Admin = lazy(() => import('./pages/Admin')) // only admins download this

const PAGES = { home: Home, deposit: Deposit, buy: Buy, sell: Sell, withdraw: WithdrawInr, 'withdraw-usdt': WithdrawUsdt, history: History, team: Team, banks: Banks, kyc: Kyc, profile: Profile, support: Support, notices: Notices, admin: Admin }

const NAV = [
  ['home', 'Home', 'home'],
  ['sell', 'Sell USDT', 'swap'],
  ['buy', 'Buy USDT', 'cart'],
  ['deposit', 'Deposit', 'down'],
  ['withdraw', 'Withdraw', 'up'],
  ['history', 'History', 'list'],
  ['team', 'Refer & earn', 'team'],
  ['banks', 'Payout accounts', 'bank'],
  ['kyc', 'KYC', 'shield'],
  ['notices', 'Notices', 'bell'],
  ['support', 'Support', 'help'],
  ['profile', 'Profile', 'user'],
]
const TABS = [['home', 'Home', 'home'], ['sell', 'Trade', 'swap'], ['history', 'History', 'list'], ['team', 'Team', 'team'], ['profile', 'Me', 'user']]

export default function App() {
  const db = useDb()
  const route = useRoute()
  const user = currentUser()

  if (!db.ready) return <div className="splash"><CoinMark size={72} /><span>Loading RyvexCoins…</span></div>
  if (db.offline && !db.settings) return <div className="splash"><CoinMark size={72} muted /><b>Can't reach the server</b><span>{db.offline}</span><button className="btn primary" onClick={() => location.reload()}>Try again</button></div>

  if (!user) return route === 'signup' ? <Signup /> : <Login />
  if (route === 'login' || route === 'signup') { go('home'); return null }

  const isAdmin = user.role === 'admin'
  const key = PAGES[route] ? route : 'home'
  const Page = key === 'admin' && !isAdmin ? Home : PAGES[key]
  const nav = isAdmin ? [['admin', 'Admin console', 'admin'], ...NAV] : NAV

  return (
    <div className="shell">
      <aside className="side">
        <a href="#home" className="brand"><Wordmark /></a>
        <nav>
          {nav.map(([r, label, ic]) => (
            <a key={r} href={'#' + r} className={key === r ? 'on' : ''}><Icon n={ic} />{label}</a>
          ))}
        </nav>
        <button className="navout" onClick={async () => { await logout(); go('login') }}><Icon n="out" />Log out</button>
      </aside>

      <header className="top">
        <a href="#home" className="brand"><Wordmark size={30} /></a>
        <div className="top-r">
          {isAdmin && <a className="chip" href="#admin">Admin</a>}
          <a className="icon-btn" href="#notices" aria-label="Notices"><Icon n="bell" /></a>
        </div>
      </header>

      <main className="main" data-page={key}><Suspense fallback={<p className="muted">Loading…</p>}><Page /></Suspense></main>

      <nav className="tabs">
        {TABS.map(([r, label, ic]) => (
          <a key={r} href={'#' + r} className={key === r || (r === 'sell' && ['buy', 'deposit', 'withdraw', 'withdraw-usdt'].includes(key)) ? 'on' : ''}><Icon n={ic} /><span>{label}</span></a>
        ))}
      </nav>
    </div>
  )
}

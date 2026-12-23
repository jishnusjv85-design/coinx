import { flushSync } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useId, useState, useSyncExternalStore } from 'react'
import { getDb, subscribe } from '../store'

// ---------- data hook + router ----------
export const useDb = () => useSyncExternalStore(subscribe, getDb)

export function useRoute() {
  const read = () => location.hash.replace('#', '') || 'home'
  const [r, setR] = useState(read)
  useEffect(() => {
    const show = () => { setR(read()); window.scrollTo(0, 0) }
    // Animate page changes with the browser's own View Transitions; older browsers just switch
    const f = () => {
      if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return show()
      const t = document.startViewTransition(() => flushSync(show))
      for (const p of [t.ready, t.finished]) p.catch(() => {}) // skipped when the user moves on quickly
    }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return r
}
export const go = (r) => { location.hash = r }

// ---------- formatters ----------
export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const usdt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' USDT'
export const when = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const day = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
export const mask = (s) => (s ? '•••• ' + String(s).slice(-4) : '')

export const TX_LABEL = { deposit: 'USDT deposit', buy: 'Buy USDT', sell: 'Sell USDT', withdraw_inr: 'INR withdrawal', withdraw_usdt: 'USDT withdrawal', commission: 'Referral commission', adjust: 'Balance adjustment' }

// ---------- toast ----------
const ToastCtx = createContext(() => {})
export function ToastHost({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random()
    setItems((x) => [...x, { id, text, kind }])
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((i) => <div key={i.id} className={'toast ' + i.kind}>{i.text}</div>)}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

// run an async API action: tracks busy state, toasts errors / success.
// const [busy, run] = useRun();  await run(() => sellUsdt({usdt}), 'Sold')  -> result or false
export function useRun() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (fn, ok) => {
    if (busy) return false
    setBusy(true)
    try { const r = await fn(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); return r ?? true }
    catch (e) { toast(e.message, 'err'); return false }
    finally { setBusy(false) }
  }
  return [busy, run]
}
export function Btn({ busy, children, className = 'primary', ...p }) {
  return <button className={'btn ' + className} disabled={busy || p.disabled} {...p}>{busy ? <span className="spin" aria-label="Working" /> : children}</button>
}

export async function copy(text, toast) {
  try { await navigator.clipboard.writeText(text); toast('Copied') } catch { toast('Copy blocked: select and copy manually', 'err') }
}

// ---------- primitives ----------
export function Field({ label, hint, children, id }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="lbl">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  )
}

export function Status({ s }) {
  const map = { completed: 'Completed', pending: 'Pending', rejected: 'Rejected', approved: 'Verified', none: 'Not started', open: 'Open', answered: 'Answered', closed: 'Closed' }
  return <span className={'badge ' + s}>{map[s] || s}</span>
}

export function Empty({ title, body, action }) {
  return (
    <div className="empty">
      <CoinMark size={44} muted />
      <b>{title}</b>
      {body && <p>{body}</p>}
      {action}
    </div>
  )
}

export function PageHead({ title, sub, back, right }) {
  return (
    <div className="phead">
      <div>
        {back && <a className="back" href={'#' + back}><Icon n="back" /> Back</a>}
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

export function Modal({ open, title, children, onClose }) {
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && onClose()
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
        {children}
      </div>
    </div>
  )
}

// ---------- brand ----------
export function CoinMark({ size = 36, muted = false }) {
  const id = useId() // unique per coin: a shared gradient disappears when the first coin is hidden (phones)
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true" className={muted ? 'coin muted' : 'coin'}>
      <defs>
        <linearGradient id={id + 'cg'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffd76a" /><stop offset=".55" stopColor="#e3a21a" /><stop offset="1" stopColor="#a86a06" /></linearGradient>
        <linearGradient id={id + 'cf'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f7bf3c" /><stop offset="1" stopColor="#c98510" /></linearGradient>
      </defs>
      <circle cx="64" cy="67" r="57" fill="#7a4a03" />
      <circle cx="64" cy="62" r="57" fill={`url(#${id}cg)`} />
      <circle cx="64" cy="62" r="45" fill={`url(#${id}cf)`} stroke="#fff3c4" strokeOpacity=".75" strokeWidth="2.5" />
      <circle cx="64" cy="62" r="39" fill="none" stroke="#8a5503" strokeOpacity=".45" strokeWidth="1.5" strokeDasharray="2 4" />
      <text x="64" y="79" textAnchor="middle" fontFamily="Sora,Arial Black,sans-serif" fontWeight="800" fontSize="44" letterSpacing="-2" fill="#5a3700">RC</text>
      <text x="64" y="77" textAnchor="middle" fontFamily="Sora,Arial Black,sans-serif" fontWeight="800" fontSize="44" letterSpacing="-2" fill="#fff6d6">RC</text>
      <path d="M30 40a42 42 0 0 1 30-20" stroke="#fff" strokeOpacity=".75" strokeWidth="5" strokeLinecap="round" fill="none" />
    </svg>
  )
}
export function Wordmark({ size = 34 }) {
  return <span className="wordmark"><CoinMark size={size} /><span>Ryvex<b>Coins</b></span></span>
}

// ---------- icons (stroke, 24px grid) ----------
const P = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  down: 'M12 4v12m0 0l-5-5m5 5l5-5M5 20h14',
  up: 'M12 20V8m0 0l-5 5m5-5l5 5M5 4h14',
  swap: 'M7 7h13l-4-4M17 17H4l4 4',
  cart: 'M3 4h2l2.4 11h11L21 7H6.2M9 20h.01M18 20h.01',
  bank: 'M3 10l9-6 9 6M5 10v8m4-8v8m6-8v8m4-8v8M3 21h18',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  team: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm13 9v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  user: 'M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14m0 3h.01',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  admin: 'M4 21V10m0-4V3m8 18v-7m0-4V3m8 18v-5m0-4V3M2 10h4m4 4h4m4-2h4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  back: 'M15 18l-6-6 6-6',
  x: 'M6 6l12 12M18 6L6 18',
  out: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3',
  check: 'M5 12l5 5L20 7',
  chevron: 'M9 6l6 6-6 6',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zm14 7h.01',
}
export function Icon({ n, size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
}

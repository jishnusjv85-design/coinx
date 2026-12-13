// RyvexCoins API client.
// Holds one snapshot from GET /api/state, refreshed after every action and every 20s,
// so balances, approvals and rate changes made by others show up without reloading.

const BASE = import.meta.env.VITE_API_URL || ''
let snap = { ready: false, me: null }
const listeners = new Set()
const emit = () => listeners.forEach((f) => f())
export const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f) }
export const getDb = () => snap

async function api(path, method = 'GET', body) {
  let res
  try {
    res = await fetch(BASE + '/api' + path, {
      method, credentials: 'include',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'ryvexcoins' },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch { throw new Error('Cannot reach the server. Check your connection.') }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

let inflight = null
export function refresh() {
  inflight ||= api('/state').then((s) => { snap = { ...s, ready: true, offline: false }; emit() })
    .catch((e) => { snap = { ...snap, ready: true, offline: e.message }; emit() })
    .finally(() => { inflight = null })
  return inflight
}
refresh()
setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 20000)
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh())

const act = (path, method = 'POST') => async (body) => { const r = await api(path, method, body); await refresh(); return r }

export const currentUser = () => snap.me
export function effectiveSellRate(usdt, s = snap.settings) {
  if (!s) return 0
  const tier = [...s.tiers].sort((a, b) => b.min - a.min).find((t) => usdt >= t.min)
  return +(s.sellRate + (tier ? tier.bonus : 0)).toFixed(2)
}

// auth
export const signup = act('/auth/signup')
export const login = (email, password) => act('/auth/login')({ email, password })
export const logout = async () => { await api('/auth/logout', 'POST'); snap = { ...snap, me: null }; emit(); refresh() }

// wallet
export const createDeposit = act('/deposit')
export const createBuy = act('/buy')
export const sellUsdt = act('/sell')
export const withdrawInr = act('/withdraw-inr')
export const withdrawUsdt = act('/withdraw-usdt')

// account
export const addBank = act('/banks')
export const removeBank = (id) => act('/banks/' + id, 'DELETE')()
export const setDefaultBank = (id) => act(`/banks/${id}/default`)()
export const submitKyc = act('/kyc')
export const updateProfile = act('/profile')
export const changePassword = (old, next) => act('/password')({ old, next })
export const setPin = (pin, password) => act('/pin')({ pin, password })
export const createTicket = act('/tickets')
export const replyTicket = (id, text) => act(`/tickets/${id}/reply`)({ text })
export const closeTicket = (id) => act(`/tickets/${id}/close`)()

// admin
export const approveTxn = (id, ref) => act(`/admin/txns/${id}/approve`)({ ref })
export const rejectTxn = (id, note) => act(`/admin/txns/${id}/reject`)({ note })
export const reviewKyc = (userId, approve, note) => act('/admin/kyc/' + userId)({ approve, note })
export const updateSettings = act('/admin/settings')
export const setFrozen = (id, frozen) => act(`/admin/users/${id}/freeze`)({ frozen })
export const adjustBalance = (id, asset, delta, reason) => act(`/admin/users/${id}/adjust`)({ asset, delta, reason })
export const addNotice = (title, body) => act('/admin/notices')({ title, body })
export const deleteNotice = (id) => act('/admin/notices/' + id, 'DELETE')()
export const kycDocUrl = (userId) => `${BASE}/api/admin/kyc-doc/${userId}`

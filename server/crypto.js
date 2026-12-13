// Password / PIN hashing with scrypt. The async version runs on libuv's thread pool,
// so many logins at once don't block the event loop for other users.
import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)
const KEYLEN = 32

export function hashSync(plain) {
  const salt = crypto.randomBytes(16).toString('hex')
  return `scrypt$${salt}$${crypto.scryptSync(plain, salt, KEYLEN).toString('hex')}`
}
export async function hash(plain) {
  const salt = crypto.randomBytes(16).toString('hex')
  return `scrypt$${salt}$${(await scrypt(plain, salt, KEYLEN)).toString('hex')}`
}
export async function verify(plain, stored) {
  if (!stored) return false
  const [, salt, h] = stored.split('$')
  const got = await scrypt(String(plain), salt, KEYLEN)
  const want = Buffer.from(h, 'hex')
  return want.length === got.length && crypto.timingSafeEqual(got, want)
}

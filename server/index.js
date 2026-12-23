// Entry point everywhere: local, Docker, VPS and Vercel (which also needs the default export).
import { app, ready } from './app.js'
import { db } from './db.js'

const port = Number(process.env.PORT || 4000)
const server = app.listen(port, () => console.log(`RyvexCoins API on http://localhost:${port}`))
server.keepAliveTimeout = 65_000

// On Vercel keep running, so /api/health can say what is missing. Elsewhere stop, so the problem is noticed.
ready().catch((e) => { console.error(e.message); if (!process.env.VERCEL) process.exit(1) })

const stop = () => { server.close(async () => { await db.close(); process.exit(0) }) }
process.on('SIGTERM', stop)
process.on('SIGINT', stop)

export default app

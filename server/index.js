// Starts the API as a normal server (local, Docker, VPS). Vercel uses app.js directly.
import { app, ready } from './app.js'
import { db } from './db.js'

await ready()
const port = Number(process.env.PORT || 4000)
const server = app.listen(port, () => console.log(`RyvexCoins API on http://localhost:${port}`))
server.keepAliveTimeout = 65_000

const stop = () => { server.close(() => { db.close(); process.exit(0) }) }
process.on('SIGTERM', stop)
process.on('SIGINT', stop)

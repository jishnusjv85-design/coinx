# RyvexCoins

USDT ⇄ INR trading web app: React + Vite frontend, Node/Express API, SQLite database (local file, or hosted on Turso).

## Features

**Users**
- Sign up / log in (secure httpOnly session cookie), referral code at signup (`?ref=CODE#signup` links work)
- Home: total value, USDT + INR balances, live sell rate with 30-day chart, volume-bonus tiers
- Sell USDT → instant INR credit, rate locked at confirm, bigger orders get a better rate
- Buy USDT → pay by UPI (QR + deep link generated with the amount), submit 12-digit UTR, admin confirms
- Deposit USDT on TRC20 / BEP20 / ERC20 (address + QR, submit tx hash, admin confirms)
- Withdraw INR to bank or UPI, withdraw USDT to an external wallet (both need KYC + 4-digit transaction PIN, PIN locks after 5 wrong tries)
- Payout accounts (bank with IFSC check, or UPI ID), up to 5, default account
- KYC: PAN, DOB, ID upload (JPG/PNG/WEBP/PDF ≤ 2 MB)
- History with type/status filters, search and transaction detail
- Refer & earn: 2 levels (default 0.3% / 0.1% of sale value), paid instantly, team list, WhatsApp/Telegram share
- Notices, support tickets with replies, FAQ, profile, change password / PIN

**Admin console** (`#admin`, admin role only)
- KPIs: users, 24h volume, payouts, total USDT/INR owed to users, items waiting
- Approval queue: confirm deposits & UPI buys (credits USDT), mark withdrawals paid with UTR / tx hash, reject (refunds automatically)
- KYC review with document viewer
- Users: search, balances, put account on hold, credit/debit with a ledger reason
- Rates & settings: buy/sell rate, volume tiers, limits, referral %, UPI ID, deposit addresses + network fees per chain, maintenance mode
- Notices, support tickets, full transaction ledger

## Run locally

```bash
npm run setup          # installs frontend + server packages
npm run server         # API on http://localhost:4000 (seeds demo data on first run)
npm run dev            # frontend on http://localhost:5173 (proxies /api to :4000)
```

Demo logins (off in production unless `SEED_DEMO=true`): `demo@ryvexcoins.com` / `demo123` (PIN 1234), `admin@ryvexcoins.com` / `admin123`.

## Deploy (Vercel)

`vercel.json` runs the React app and the API as two services. Vercel's disk is wiped between runs, so the data lives in a hosted [Turso](https://turso.tech) database (SQLite-compatible).

1. In the Vercel project, open **Storage** and add **Turso** (or create a database on turso.tech).
2. In **Settings → Environment Variables**, make sure these exist: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET` (`openssl rand -hex 32`), `ADMIN_PASSWORD` (8+ characters).
3. Redeploy, then open `/api/health`. It returns `{"ok":true}`, or names the setting that is missing.

Tables and the admin account are created on the first request. KYC files are stored in the database. Request rate limits are counted per server copy.

## Deploy (single server)

```bash
cp .env.example .env        # set JWT_SECRET, ADMIN_PASSWORD, SEED_DEMO=false
docker compose up -d --build
```
Put nginx in front for HTTPS (`deploy/nginx.conf`, then `certbot --nginx`). The API serves the built React app, so it's one origin and one container. Data (database + KYC files) lives in the `ryvexcoins-data` volume: back it up daily (e.g. `sqlite3 /data/ryvexcoins.db ".backup '/backups/rc-$(date +%F).db'"`).

Without Docker: `npm run setup && npm run build && NODE_ENV=production JWT_SECRET=... npm start` (use pm2 or systemd to keep it running).

## Capacity: tested at 100 simultaneous users

`server/loadtest.js` signs up 100 users at the same moment, funds them, then has all 100 refresh, sell and submit deposits non-stop for 30 seconds (far more than real users do):

| | result |
|---|---|
| Throughput | ~615 requests/second, 0 server errors |
| Balance state (`/state`) | p50 6 ms, p95 30 ms, p99 61 ms |
| Sell | p50 4 ms, p95 22 ms, p99 46 ms |
| 100 sign-ups at once | all done in ~2 s (password hashing) |
| Double-spend test | 20 parallel full-balance sells → exactly 1 succeeds |
| Ledger check | final balances match expected to the paisa |

Real usage of 100 active users (one refresh every 20 s plus occasional trades) is roughly 5–10 requests/second, so there is large headroom. Run it yourself: start the server with `RATE_LIMIT=100000 AUTH_RATE_LIMIT=100000`, then `npm --prefix server run loadtest -- 100 30`.

Why it is safe under concurrency: every balance change runs inside a SQLite transaction with a conditional update (`... WHERE usdt >= ?`), money is stored as integer paise/cents, and the database has a `CHECK (usdt >= 0 AND inr >= 0)` constraint.

**Scaling past a few thousand users:** move to PostgreSQL (schema in `server/db.js` maps directly), run 2+ API instances behind the load balancer, keep KYC files in S3.

## API

All under `/api`. Mutating calls need header `x-requested-with: ryvexcoins` (CSRF guard).

| Method | Path | |
|---|---|---|
| POST | /auth/signup, /auth/login, /auth/logout | |
| GET | /state | everything the signed-in screen needs (admin gets an `admin` block) |
| POST | /sell, /buy, /deposit, /withdraw-inr, /withdraw-usdt | |
| POST/DELETE | /banks, /banks/:id, /banks/:id/default | |
| POST | /kyc, /profile, /password, /pin | |
| POST | /tickets, /tickets/:id/reply, /tickets/:id/close | |
| POST | /admin/txns/:id/approve, /admin/txns/:id/reject | |
| POST | /admin/kyc/:userId, /admin/settings, /admin/users/:id/freeze, /admin/users/:id/adjust, /admin/notices | |
| GET | /admin/kyc-doc/:userId, /health | |

## Before going live

- Set real deposit addresses and UPI ID in **Admin → Rates & settings** (the demo ones say `DEMO`).
- Deposits and UPI payments are confirmed **manually** by admin. To automate, add a TronGrid/BscScan watcher for deposit hashes and a payment gateway webhook for UPI.
- Crypto (VDA) service providers in India must register with **FIU-IND** under the PMLA and keep KYC/transaction records; get legal advice on GST and TDS (Sec 194S) handling.
- Change the admin password, set `SEED_DEMO=false`, keep `JWT_SECRET` secret, enable HTTPS.

Logo: `public/logo.svg` (gold coin with RC); same mark is in `src/components/ui.jsx` (`CoinMark`).

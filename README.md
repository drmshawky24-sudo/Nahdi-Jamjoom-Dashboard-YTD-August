# Nahdi Sell-Out Dashboard

Sales dashboard for Nahdi pharmacy sell-out data (Jamjoom Pharma). Node.js + Express, no database required.

## What it does

- Sign-in with two roles: **Admin** (upload data, manage users) and **Viewer** (read-only).
- Viewers can be limited to specific regions. The server only sends the rows a user is allowed to see.
- Pages: Overview, BU & Category, Products and Regions, plus Data and Users for admins.
- Like-for-like YTD: the latest month in the current year is detected automatically and the previous year is compared over the same months.
- Admins upload the monthly `.xlsx` (sheet **Nahdi Sales Out**), preview it, then replace the data for everyone.
- Passwords are hashed with bcrypt. Sessions use signed, HTTP-only cookies. Login attempts are rate-limited.

## Run locally

```bash
npm install
npm start
```

Open http://localhost:3000

Admin: `admin` / `Jamjoom@Admin26` (must be changed at first sign-in; set `ADMIN_PASSWORD` before the first start to use your own).

### Fixed viewer accounts

`seed/users.json` holds viewer accounts with fixed passwords (stored as bcrypt hashes). They are created at start-up, never asked to change their password, cannot change it in the app, and get their seed password back on every restart. To change one, replace its hash:

```bash
node -e "console.log(require('bcryptjs').hashSync('NewPassword', 10))"
```

## Deploy

The app stores users, data and upload history as JSON files in `DATA_DIR`. **Use a persistent disk**, or every redeploy resets to the starting data and default accounts.

### Render (recommended)
1. Push this folder to a private GitHub repository.
2. In Render: **New → Blueprint**, pick the repo. `render.yaml` creates the web service with a 1 GB disk at `/var/data` and a random `SESSION_SECRET`.
3. Enter `ADMIN_PASSWORD` when asked, then deploy.
4. Add your own domain under **Settings → Custom Domains**.

Persistent disks need a paid Render plan (Starter).

### Railway
New project → Deploy from GitHub. Add a **Volume** mounted at `/data`, then set variables `NODE_ENV=production`, `DATA_DIR=/data`, `SESSION_SECRET=<long random string>`.

### Docker / any VPS
```bash
docker build -t nahdi-dashboard .
docker run -d -p 3000:3000 -v nahdi-data:/app/data \
  -e SESSION_SECRET=<long random string> nahdi-dashboard
```
Put it behind HTTPS (Nginx, Caddy or your host's proxy). Cookies are marked `Secure` when `NODE_ENV=production`.

## Environment variables

See `.env.example`. `PORT`, `NODE_ENV`, `SESSION_SECRET`, `DATA_DIR`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SESSION_HOURS`.

## Monthly update

1. Save the workbook in Excel (so formula results are stored) as `.xlsx`.
2. Sign in as admin → **Data** → upload → check the preview → **Replace data for everyone**.

Required columns in **Nahdi Sales Out**: `JP_Prod_Name, Region, JP_Code, JP_Cat_Name, JP_BU, JP_PROD_TYPE, Sum of Units, Month, Year`. `Sales Out Value` and `Net Sale Value` are used when present; otherwise they are calculated from `Front Price` / `Net price`.

## Locked out?

On the server:
```bash
npm run reset-password -- admin NewPassword123
```

## Files

```
server.js            API, sessions, static files
lib/parse.js         Excel reader
lib/store.js         JSON file storage, default accounts
public/              Dashboard (HTML, CSS, JS)
seed/dataset.json    Starting data (Jan 2025 – Aug 2026)
scripts/             Password reset
```

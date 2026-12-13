# Self-hosting AliOS

AliOS is one Next.js server and one Postgres database. This guide gets it running on your own server, then covers email, Google, file storage, scheduled jobs, backups and upgrades.

## What you need

- A server or container platform that runs Docker (or Node.js 24)
- Postgres 15 or newer: managed (Neon, Supabase, RDS, Cloud SQL) or your own
- A domain with HTTPS in front of AliOS. Passkeys, Google sign-in and the AI connectors need it.

Trying it on one machine? Leave out `DATABASE_URL` and AliOS uses an embedded Postgres (PGlite) in `.data/`. That's fine for one person and for testing, but use real Postgres for anything you can't lose.

## 1. Generate the three secrets

```bash
# SESSION_PASSWORD: signs session cookies
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# APP_ENCRYPTION_KEY: encrypts 2FA secrets, vault entries and storage keys
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> **Back up `APP_ENCRYPTION_KEY` and never change it.** Everything encrypted with it becomes unreadable if it's lost or replaced. Keep it in your password manager, apart from your database backups.

## 2. Run it with Docker

```bash
docker build --target runner  -t alios .
docker build --target migrate -t alios-migrate .

# Apply database migrations (run this again after every upgrade)
docker run --rm -e DATABASE_URL=postgres://user:pass@host/alios alios-migrate

# Start the server
docker run -d --name alios -p 8080:8080 \
  -e APP_URL=https://alios.example.com \
  -e SESSION_PASSWORD=<from step 1> \
  -e APP_ENCRYPTION_KEY=<from step 1> \
  -e DATABASE_URL=postgres://user:pass@host/alios \
  -e TRUSTED_PROXY_HOPS=1 \
  alios
```

Put a reverse proxy with HTTPS (Caddy, nginx, Traefik or your platform's load balancer) in front of port 8080, and set `TRUSTED_PROXY_HOPS` to the number of proxies in front of AliOS. Sign-in rate limits use it to find the visitor's real address.

**Embedded database in Docker:** leave out `DATABASE_URL` and mount a volume at `/app/.data`, for example `-v alios-data:/app/.data`. Migrations then run on their own at startup.

**Without Docker:** `npm ci && npm run build && npm run db:migrate && npm start` with the same variables set.

**For $0:** [deploy-oracle.md](deploy-oracle.md) runs AliOS, Postgres, scheduled jobs and backups on one Oracle Cloud Always Free VM behind Cloudflare Tunnel, with ready-made systemd units in `deploy/oracle/`.

## 3. Create your account

Open your `APP_URL` and sign up. Each account gets its own workspace. To give yourself the platform admin console (`/admin`), run this from a checkout of the source, with the same `DATABASE_URL`:

```bash
npm run admin:grant -- you@example.com --owner
```

Further admins are then managed from the console's Admins page.

## Environment reference

Only the first three are required. Every optional feature turns itself off, and hides its buttons, when its variables are missing. [`.env.example`](../.env.example) has a comment for each one.

| Variable | Needed for |
|---|---|
| `APP_URL` | **Required.** The public address. Passkeys are bound to its host name, so set it before anyone adds a passkey. |
| `SESSION_PASSWORD` | **Required.** Signs session cookies. |
| `APP_ENCRYPTION_KEY` | **Required.** Encrypts secrets at rest. Never change it. |
| `DATABASE_URL` | Postgres. Empty means embedded PGlite. |
| `DB_POOL_MAX` | Connections per server process (default 10). |
| `TRUSTED_PROXY_HOPS` | Proxies in front of AliOS (default 1). |
| `APP_TIMEZONE` | Default time zone for new workspaces. |
| `SMTP_URL` or `RESEND_API_KEY`, and `MAIL_FROM` | Sign-up confirmation, password reset and notifications. Without them, links are printed to the server log. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | "Continue with Google" and Google Calendar: see [google.md](google.md). |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | The default file storage. Without them, workspaces connect their own bucket. |
| `CRON_SECRET` | Protects the scheduled-jobs endpoint (below). |
| `TERMS_URL`, `PRIVACY_URL` | Your Terms and Privacy policy, linked on the sign-up page. Without both, sign-up shows no legal line. |
| `BILLING_MODE`, `SLICKPAY_*`, `TELEGRAM_*` | Selling AliOS as a hosted service. **Leave them unset when self-hosting:** then there's no trial, no plan limit and no lock, and the plan pages are hidden. |

## File storage

- **Default storage:** a private S3-compatible bucket set with the `R2_*` variables (Cloudflare R2 or any S3-compatible service). The bucket needs a CORS rule that allows `PUT` and `GET` from `APP_URL`.
- **A workspace's own bucket:** owners and admins can connect any S3-compatible bucket (R2, S3, Backblaze B2, Wasabi or a custom endpoint) in Settings → Storage. AliOS checks the keys, sets CORS when the keys allow it, and moves existing files across in the background. Keys are stored encrypted.

## Scheduled jobs

Project rules, reminders and clean-up run from `/api/cron/rules`. Call it every 5 to 15 minutes from any scheduler:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://alios.example.com/api/cron/rules
```

Use a cron job, a systemd timer, Cloud Scheduler or your platform's cron feature.

## Backups

Back up two things, and keep them apart:

1. **The database:** `pg_dump` on a schedule, or your provider's point-in-time recovery. For embedded PGlite, stop AliOS and copy `.data/`.
2. **`APP_ENCRYPTION_KEY`:** without it, a database backup can't decrypt vault entries or 2FA secrets.

Uploaded files live in your bucket, so use the bucket's own versioning or replication.

## Upgrading

```bash
git pull                      # or check out the new release tag
docker build --target runner  -t alios .
docker build --target migrate -t alios-migrate .
docker run --rm -e DATABASE_URL=... alios-migrate
docker restart alios
```

Read the release notes first: they flag anything that needs a manual step. Migrations only move forward, so take a backup before you upgrade.

## Locked out?

`npm run auth:reset -- --password` or `-- --2fa` (run from a checkout of the source, with the same `DATABASE_URL`) resets an account's password and two-factor. It also signs out every device, revokes AI tokens and removes passkeys, unless you add `--keep-tokens` or `--keep-passkeys`.

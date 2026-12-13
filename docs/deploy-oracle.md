# Deploying on Oracle Cloud Always Free

AliOS runs for $0 on one Oracle Cloud **Always Free** VM: Node and Postgres on the same machine, published through **Cloudflare Tunnel**, with files and backups in **R2**. This page is for whoever deploys it.

## How it fits together

| Part | Where | Free allowance (checked 2026-11-29) |
|---|---|---|
| App (Next.js, `next start`) | The VM, `127.0.0.1:3000`, systemd `alios.service` | Ampere A1: 2 OCPUs and 12 GB in total (Oracle cut it from 4/24 on 2026-06-15) |
| Database | Postgres 16 on the VM, localhost only | Part of the VM: no compute-hour cap, unlike Neon Free (100 CU-hours a month) |
| Public HTTPS | Cloudflare Tunnel (outbound from the VM; no open ports) | Free, with Cloudflare's DNS, CDN and WAF in front |
| Files | R2 (`R2_*`), as before | 10 GB storage, no egress fees |
| Backups | Nightly `pg_dump`, encrypted, to R2 `backups/`, 14 days kept | Inside R2's 10 GB |
| Scheduled jobs | `alios-cron.timer`, every 15 minutes, calls `/api/cron/rules` | |
| Email | Resend (3,000 a month free) or SMTP | |

**Oracle reclaims idle Always Free VMs.** A VM counts as idle when, over 7 days, CPU (95th percentile), network and memory are all under 20%. A quiet app can look like that. The safe fix is to upgrade the Oracle account to **Pay As You Go**: Always Free resources stay free, and you're only charged for anything beyond them. Set a budget alert at $1 so nothing slips through. Postgres's 3 GB cache also keeps memory use up once the database is warm.

## One-time setup

**You (accounts and keys):**
1. Create the Oracle Cloud account (it asks for a card to verify you; Always Free resources aren't charged). Upgrading to Pay As You Go is recommended (see above).
2. Create the instance:
   - Compute → Instances → Create.
   - Image: Ubuntu 24.04. Shape: VM.Standard.A1.Flex with 2 OCPUs and 12 GB.
   - Boot volume: 100 GB (inside the free 200 GB).
   - SSH key: paste the public key Claude generated (`~/.ssh/alios_oracle.pub`).
   - Send the public IP.
3. Cloudflare dashboard → Zero Trust → Networks → Tunnels → Create a tunnel (cloudflared).
   - Public hostname: your domain, pointing to service `http://127.0.0.1:3000`.
   - Keep the install command (it holds the tunnel token) for step 6.

**On the VM** (Claude can do 4–5 over SSH):

4. Copy `deploy/oracle/` up and run `sudo bash setup.sh`. It installs Node 22, Postgres 16, cloudflared, the services and the timers, and closes every port except SSH.
5. Fill in `/etc/alios/alios.env` from `.env.prod` (without `DATABASE_URL`; setup.sh made `/etc/alios/db.env`). Set `TRUSTED_PROXY_HOPS=1` (Cloudflare's edge adds the visitor's address) and `APP_URL=https://<your domain>`. Fill `/etc/alios/backup.env` with the R2 keys and a `BACKUP_PASSPHRASE`, and keep a copy of the passphrase somewhere safe.
6. **You:** `sudo cloudflared service install <token>` (the command from step 3).

## Deploying

```bash
deploy/oracle/deploy.sh ubuntu@<vm ip>
```

It uploads the working tree (no `node_modules`, builds, local data or `.env` files), then on the VM runs `npm ci`, the build and `drizzle-kit migrate`, switches `/opt/alios/current`, restarts, and checks `/login`. The last 3 releases are kept. To roll back, point `current` at the previous one and `sudo systemctl restart alios`.

## Moving production's data from Neon (once)

With the app stopped (`sudo systemctl stop alios`):

```bash
pg_dump -Fc "<Neon URL>" > neon.dump
sudo -u postgres pg_restore --no-owner --role=alios -d alios neon.dump
sudo systemctl start alios
```

Same `APP_ENCRYPTION_KEY` and `SESSION_PASSWORD` as before, so 2FA, vault secrets and sign-ins keep working. Keep Neon for a week, then delete the project.

## Backups and restore

`sudo systemctl start alios-backup` runs one now; `journalctl -u alios-backup` shows the result. To restore:

```bash
sudo bash -c 'set -a; . /etc/alios/backup.env; set +a; export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY RCLONE_CONFIG_R2_ENDPOINT=https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com;
  rclone cat r2:$R2_BUCKET/backups/<file> | openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE | sudo -u postgres pg_restore --clean --if-exists --no-owner --role=alios -d alios'
```

Test a restore once before you rely on it.


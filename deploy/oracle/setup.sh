#!/usr/bin/env bash
# One-time setup of an Oracle Cloud Always Free VM (Ampere A1, Ubuntu 24.04) for
# AliOS: Node 22, Postgres 16 on localhost, the app as a systemd service on
# 127.0.0.1:3000 (reached only through Cloudflare Tunnel), the cron job, and
# nightly encrypted backups to R2. docs/deploy-oracle.md.
#
#   sudo bash setup.sh
#
# Safe to run again: it only adds what's missing. No secret is passed in: the
# database password is generated here and written to /etc/alios/db.env (root, 600).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }

echo "== Packages"
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw unattended-upgrades postgresql-common rclone openssl
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Node.js 22"
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== PostgreSQL 16 (localhost only)"
if ! command -v psql >/dev/null || ! psql --version | grep -q ' 16'; then
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  apt-get install -y postgresql-16
fi
PGCONF=/etc/postgresql/16/main/conf.d/alios.conf
cat > "$PGCONF" <<'CONF'
# AliOS on a 2 OCPU / 12 GB Always Free VM. Local connections only.
listen_addresses = 'localhost'
max_connections = 100
shared_buffers = 3GB
effective_cache_size = 8GB
work_mem = 16MB
maintenance_work_mem = 512MB
random_page_cost = 1.1
shared_preload_libraries = 'pg_stat_statements'
CONF
systemctl restart postgresql

echo "== App user, folders, database"
id alios >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/alios --shell /usr/sbin/nologin alios
install -d -o alios -g alios -m 750 /opt/alios /opt/alios/releases
install -d -o root -g alios -m 750 /etc/alios
if [ ! -f /etc/alios/db.env ]; then
  PW="$(openssl rand -hex 24)"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE ROLE alios LOGIN PASSWORD '$PW';"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE alios OWNER alios;"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d alios -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"
  printf 'DATABASE_URL=postgresql://alios:%s@127.0.0.1:5432/alios\n' "$PW" > /etc/alios/db.env
  chmod 640 /etc/alios/db.env; chown root:alios /etc/alios/db.env
fi
# The app's own settings: fill these in once (docs/deploy-oracle.md). Never in git.
if [ ! -f /etc/alios/alios.env ]; then
  install -o root -g alios -m 640 /dev/null /etc/alios/alios.env
  echo "Created /etc/alios/alios.env: fill it in before the first deploy."
fi
# Backups: R2 keys and the passphrase that encrypts the dumps.
[ -f /etc/alios/backup.env ] || install -o root -g root -m 600 /dev/null /etc/alios/backup.env

echo "== systemd units"
HERE="$(cd "$(dirname "$0")" && pwd)"
install -m 644 "$HERE"/alios.service "$HERE"/alios-cron.service "$HERE"/alios-cron.timer "$HERE"/alios-backup.service "$HERE"/alios-backup.timer /etc/systemd/system/
install -m 755 "$HERE"/backup.sh /usr/local/bin/alios-backup
systemctl daemon-reload
systemctl enable alios.service alios-cron.timer alios-backup.timer

echo "== Firewall: SSH only (the app is reached through Cloudflare Tunnel, outbound)"
ufw allow OpenSSH
ufw --force enable

echo "== Cloudflare Tunnel client"
if ! command -v cloudflared >/dev/null; then
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | gpg --dearmor -o /usr/share/keyrings/cloudflare-main.gpg
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" > /etc/apt/sources.list.d/cloudflared.list
  apt-get update -y && apt-get install -y cloudflared
fi

echo
echo "Done. Next (docs/deploy-oracle.md):"
echo " 1. Fill /etc/alios/alios.env and /etc/alios/backup.env (sudo nano ...)."
echo " 2. From your machine: deploy/oracle/deploy.sh <user>@<ip>"
echo " 3. Connect the tunnel: sudo cloudflared service install <token from the Cloudflare dashboard>"

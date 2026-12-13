#!/usr/bin/env bash
# Nightly backup (alios-backup.timer): pg_dump of the alios database, encrypted
# with BACKUP_PASSPHRASE, uploaded to R2 under backups/, 14 days kept.
#
# /etc/alios/backup.env (root, 600):
#   R2_ACCOUNT_ID=…  R2_ACCESS_KEY_ID=…  R2_SECRET_ACCESS_KEY=…  R2_BUCKET=…
#   BACKUP_PASSPHRASE=…   (keep a copy outside the VM: without it no backup can be read)
#
# Restore (docs/deploy-oracle.md):
#   rclone cat r2:$R2_BUCKET/backups/<file> | openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE | pg_restore --clean --if-exists --no-owner --role=alios -d alios
set -euo pipefail
: "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}" "${R2_BUCKET:?}" "${BACKUP_PASSPHRASE:?}"

export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ACL=private
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

name="backups/alios-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
sudo -u postgres pg_dump -Fc alios \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE \
  | rclone rcat "r2:${R2_BUCKET}/${name}"
rclone delete --min-age 14d "r2:${R2_BUCKET}/backups/"
echo "Backed up to ${name}"

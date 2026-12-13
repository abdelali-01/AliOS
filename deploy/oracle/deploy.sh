#!/usr/bin/env bash
# Deploys the working tree to the Oracle VM (docs/deploy-oracle.md):
#
#   deploy/oracle/deploy.sh ubuntu@<vm ip> [ssh key, default ~/.ssh/alios_oracle]
#
# Uploads the code (no node_modules, builds, local data or .env files), then on
# the VM: npm ci, build, database migrations, switch the `current` release,
# restart. The last 3 releases are kept; rolling back is pointing `current` at
# the previous one and restarting.
set -euo pipefail
HOST="${1:?usage: deploy.sh user@host [key]}"
KEY="${2:-$HOME/.ssh/alios_oracle}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$HOST")
REL="$(date -u +%Y%m%d%H%M%S)"

cd "$(dirname "$0")/../.."
echo "== Packing"
tar --exclude=./node_modules --exclude='./.next*' --exclude='./.data*' --exclude='./.env*' \
    --exclude=./.git --exclude=./.claude --exclude=./.agents --exclude=./graphify-out \
    --exclude='./k6-*.json' --exclude=./users.json -czf /tmp/alios-release.tgz .

echo "== Uploading release $REL"
scp -i "$KEY" /tmp/alios-release.tgz "$HOST:/tmp/alios-release.tgz"

"${SSH[@]}" "sudo bash -s" <<REMOTE
set -euo pipefail
R=/opt/alios/releases/$REL
install -d -o alios -g alios "\$R"
tar -xzf /tmp/alios-release.tgz -C "\$R" && rm /tmp/alios-release.tgz
chown -R alios:alios "\$R"
cd "\$R"
echo "== npm ci"
sudo -u alios npm ci --no-audit --no-fund
echo "== build"
sudo -u alios bash -c 'set -a; . /etc/alios/alios.env; . /etc/alios/db.env; set +a; NODE_ENV=production npm run build'
echo "== migrations"
sudo -u alios bash -c 'set -a; . /etc/alios/db.env; set +a; npx drizzle-kit migrate'
ln -sfn "\$R" /opt/alios/current
systemctl restart alios
ls -1dt /opt/alios/releases/* | tail -n +4 | xargs -r rm -rf
sleep 5
curl -fsS -o /dev/null -w "== live: /login %{http_code}\n" http://127.0.0.1:3000/login
REMOTE
rm -f /tmp/alios-release.tgz

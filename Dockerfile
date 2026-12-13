# AliOS container (docs/self-hosting.md).
#
#   docker build --target runner  -t alios .           # the web server, on port 8080
#   docker build --target migrate -t alios-migrate .   # runs drizzle-kit migrate once
#
# No secret is ever baked in: every variable comes from the environment at run
# time (docker run -e, your platform's settings or a secret manager).

FROM node:24-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# All dependencies (the build and drizzle-kit need the dev ones).
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
# The build prerenders without DATABASE_URL (embedded PGlite in .data/, which
# never ships: next.config.ts excludes it from the trace).
RUN npm run build

# Applies drizzle/ migrations to DATABASE_URL, then exits. Run it before each
# new version starts, with a direct (non-pooled) database URL.
# Only drizzle-kit and the driver (same versions as package-lock.json), so the
# image stays small enough for Artifact Registry's free 0.5 GB.
FROM base AS migrate
COPY package.json package-lock.json ./
RUN node -e "const l=require('./package-lock.json').packages;console.log(['drizzle-kit','drizzle-orm','postgres'].map(n=>n+'@'+l['node_modules/'+n].version).join(' '))" > /tmp/pkgs \
 && mkdir /migrate && cd /migrate && npm init -y >/dev/null \
 && npm install --no-audit --no-fund $(cat /tmp/pkgs) \
 && rm -rf /root/.npm
WORKDIR /migrate
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
COPY drizzle ./drizzle
COPY drizzle.config.ts ./
USER node
CMD ["npx", "--no-install", "drizzle-kit", "migrate"]

# The web server: Next's standalone output only.
FROM base AS runner
ENV NODE_ENV=production \
    PORT=8080 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# Without DATABASE_URL (local runs only) PGlite writes .data/ here.
RUN chown node:node /app
USER node
EXPOSE 8080
CMD ["node", "server.js"]

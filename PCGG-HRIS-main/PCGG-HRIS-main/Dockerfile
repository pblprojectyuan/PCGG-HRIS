# syntax=docker/dockerfile:1.7
# =============================================================================
# PCGG HRIS — production image (single origin: Express serves /api/* and the
# built React SPA from /app/dist). See docs/deployment/DEPLOY-CONVERGE.md.
#
#   Stage 1  web-build    Vite build of the React SPA            -> /build/dist
#   Stage 2  server-deps  production-only backend node_modules   -> /build/server/node_modules
#   Stage 3  runtime      slim Node 20 + tini, non-root, read-only code
#
# Build:  docker compose --env-file .env.production build app
# =============================================================================

# Pinned by digest (multi-arch index) so every build uses the exact same base.
# Refresh deliberately: docker buildx imagetools inspect node:20-bookworm-slim
ARG NODE_IMAGE=node:20-bookworm-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0
ARG PYTHON_VERSION=3.11

# -----------------------------------------------------------------------------
# Stage 1 — build the React SPA
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS web-build
WORKDIR /build

COPY PCGG-HRIS-main/PCGG-HRIS-main/package.json PCGG-HRIS-main/PCGG-HRIS-main/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY PCGG-HRIS-main/PCGG-HRIS-main/index.html PCGG-HRIS-main/PCGG-HRIS-main/vite.config.js ./
COPY PCGG-HRIS-main/PCGG-HRIS-main/public ./public
COPY PCGG-HRIS-main/PCGG-HRIS-main/src ./src

# Single-origin deploy: leave empty so the SPA calls the relative "/api".
# Only set when the API is hosted on a different origin (AGENTS.md §10).
ARG VITE_API_BASE=
ENV VITE_API_BASE=${VITE_API_BASE}
# NODE_ENV only for the build step (npm ci above needs devDependencies). A
# NODE_ENV=development leaking in via an .env file makes Vite bundle React's
# development build: ~2.4x larger and much slower to render.
RUN NODE_ENV=production npm run build

# -----------------------------------------------------------------------------
# Stage 2 — backend production dependencies
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS server-deps
WORKDIR /build/server

# Toolchain is only a fallback for native modules (bcrypt) when no prebuilt
# binary is available; it is discarded with this stage.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

COPY PCGG-HRIS-main/PCGG-HRIS-main/server/package.json PCGG-HRIS-main/PCGG-HRIS-main/server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
 && npm cache clean --force

# -----------------------------------------------------------------------------
# Stage 2b — pinned QMODSIM Python dependencies
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS qmodsim-deps
ARG PYTHON_VERSION
RUN apt-get update \
 && apt-get install -y --no-install-recommends python${PYTHON_VERSION} python${PYTHON_VERSION}-venv \
 && rm -rf /var/lib/apt/lists/*
COPY qmodsim/requirements.txt /tmp/qmodsim-requirements.txt
RUN python${PYTHON_VERSION} -m venv /opt/qmodsim-venv \
 && /opt/qmodsim-venv/bin/python -m pip install --no-cache-dir -r /tmp/qmodsim-requirements.txt

# -----------------------------------------------------------------------------
# Stage 3 — runtime
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ARG PYTHON_VERSION

ENV NODE_ENV=production \
    PORT=3000 \
    TZ=Asia/Manila \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    QMODSIM_PYTHON=/opt/qmodsim-venv/bin/python \
    QMODSIM_ROOT=/opt/qmodsim \
    PYTHONPATH=/opt

# tini: PID 1 that forwards signals and reaps zombies.
# tzdata: lets TZ apply to the Node process (attendance "today", holiday sync).
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini tzdata ca-certificates python${PYTHON_VERSION} \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Application code is owned by root and read-only for the runtime user, so a
# compromised process cannot modify the code it runs. Seed/reset scripts and
# tests are excluded by .dockerignore — destructive seeds cannot run in prod.
COPY PCGG-HRIS-main/PCGG-HRIS-main/server/ ./server/
COPY --from=server-deps /build/server/node_modules ./server/node_modules
COPY --from=web-build /build/dist ./dist
COPY qmodsim/ /opt/qmodsim/
COPY --from=qmodsim-deps /opt/qmodsim-venv /opt/qmodsim-venv

# Upload directories are the only writable paths (mounted as a volume).
RUN mkdir -p server/uploads/announcements server/uploads/credentials \
             server/uploads/documents server/uploads/dtr-corrections \
 && chown -R node:node server/uploads \
 && chmod -R 750 server/uploads

USER node
EXPOSE 3000

# FORCE_HTTPS redirects plain-HTTP requests, so the probe declares the
# proxy-terminated scheme. /api/health touches neither Postgres nor Redis.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health',{headers:{'x-forwarded-proto':'https'},redirect:'manual'}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/index.js"]

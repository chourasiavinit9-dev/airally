# ─────────────────────────────────────────────────────────────────────────────
# Stage 1 — deps: install all npm packages (including devDeps needed for build)
# ─────────────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS deps
WORKDIR /app

# Copy manifests first for Docker layer caching
COPY package.json package-lock.json ./

# --legacy-peer-deps resolves the esbuild ↔ vite@8 peer conflict
RUN npm ci --legacy-peer-deps

# ─────────────────────────────────────────────────────────────────────────────
# Stage 2 — build: compile TypeScript + Vite production bundle
# ─────────────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build the React PWA into dist/
RUN npm run build

# ─────────────────────────────────────────────────────────────────────────────
# Stage 3 — runner: lean production image (no devDeps, no build cache)
# ─────────────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
# Cloud Run injects PORT=8080; Railway injects PORT=3000; fallback to 3000
ENV PORT=3000

# Only production deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --legacy-peer-deps && npm cache clean --force

# Server source (Express entry point + shared math/assumptions modules imported by lib/)
COPY server.ts ./
COPY server/ ./server/
COPY lib/ ./lib/
COPY src/lib/ ./src/lib/
COPY data/ ./data/

# Pre-built React frontend
COPY --from=builder /app/dist ./dist

# tsx runs TypeScript directly — no separate compile step needed
# (tsx is in devDeps but we include it via npx; or install globally below)
RUN npm install -g tsx

# Expose the port Cloud Run / Railway expect
EXPOSE ${PORT}

# Health check so orchestrators know when the app is ready
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:${PORT}/api/health || exit 1

# Run the Express server (serves API + pre-built React static files)
CMD ["tsx", "server.ts"]

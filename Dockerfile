# syntax=docker/dockerfile:1

# ---- Stage 1: Build ----
FROM node:20-alpine AS builder
WORKDIR /app

# Build tools needed only if native modules (e.g. argon2) require compilation
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY docs/package.json ./docs/

RUN npm ci --workspace=@nexacorp/api --include-workspace-root

COPY apps/api/src ./apps/api/src
RUN npm --workspace=@nexacorp/api run build

# ---- Stage 2: Production Dependencies ----
FROM node:20-alpine AS prod-deps
WORKDIR /app

RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY docs/package.json ./docs/

RUN npm ci --omit=dev --workspace=@nexacorp/api --include-workspace-root && npm cache clean --force

# ---- Stage 3: Minimal Non-Root Runtime ----
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV TZ=UTC

RUN addgroup -S nexacorp && adduser -S nexacorp -G nexacorp

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/src/db/migrations ./apps/api/dist/db/migrations
COPY apps/api/package.json ./apps/api/package.json

USER nexacorp
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "--max-old-space-size=384", "apps/api/dist/server.js"]

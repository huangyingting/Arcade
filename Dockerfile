FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

FROM deps AS builder
ARG PRISMA_SCHEMA_PATH=prisma/schema.prisma
ENV PRISMA_SCHEMA_PATH=${PRISMA_SCHEMA_PATH}
ENV DATABASE_URL=file:./docker-build.db
ENV NEXTAUTH_URL=http://127.0.0.1:3000
ENV NEXTAUTH_SECRET=docker-build-placeholder-secret-at-least-32-chars
COPY . .
RUN npm run build && npm run extension:build

FROM base AS runner
ARG PRISMA_SCHEMA_PATH=prisma/schema.prisma
ENV NODE_ENV=production
ENV PRISMA_SCHEMA_PATH=${PRISMA_SCHEMA_PATH}
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV ARCADE_STORAGE_DIR=/var/lib/arcade/storage
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-noto-cjk \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/node_modules ./node_modules
RUN npx playwright install --with-deps chromium

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src ./src
COPY --from=builder /app/docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x /app/docker-entrypoint.sh \
    && groupadd --system --gid 1001 arcade \
    && useradd --system --uid 1001 --gid arcade arcade \
    && mkdir -p /var/lib/arcade/storage /app/prisma \
    && chown -R arcade:arcade /var/lib/arcade /app /ms-playwright

USER arcade
EXPOSE 3000
VOLUME ["/var/lib/arcade"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

ENTRYPOINT ["/app/docker-entrypoint.sh"]

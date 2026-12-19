# syntax=docker.io/docker/dockerfile:1

FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.7.1 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build
RUN pnpm exec esbuild src/worker/index.ts --bundle --platform=node --format=cjs --external:pg-native --external:sharp --outfile=dist/worker.cjs \
  && pnpm exec esbuild src/updater/index.ts --bundle --platform=node --format=cjs --external:pg-native --external:sharp --outfile=dist/updater.cjs \
  && pnpm exec esbuild src/shared/db/migrate-cli.ts --bundle --platform=node --format=cjs --external:pg-native --outfile=dist/migrate.cjs \
  && pnpm exec esbuild src/shared/db/init-setup-token-cli.ts --bundle --platform=node --format=cjs --external:pg-native --external:sharp --outfile=dist/init-setup-token.cjs \
  && pnpm exec esbuild src/shared/db/bootstrap-allowlist-cli.ts --bundle --platform=node --format=cjs --external:pg-native --external:sharp --outfile=dist/bootstrap-allowlist.cjs

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/dist ./dist
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]

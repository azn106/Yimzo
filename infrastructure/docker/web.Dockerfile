# Build the Vite/React client in the pnpm workspace so workspace allowBuilds policy applies.
FROM node:22-bookworm-slim AS builder
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
WORKDIR /workspace

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/client/package.json apps/client/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/ packages/

RUN pnpm install --filter @yimzo/client --frozen-lockfile

COPY apps/client/ apps/client/
RUN pnpm --filter @yimzo/client... build

FROM nginx:stable-alpine AS runner
COPY infrastructure/nginx/default.conf /etc/nginx/conf.d/default.conf
# Vite's configured outDir is apps/client/dist/client, not apps/client/dist.
# Copy the actual built site contents into Nginx's document root.
COPY --from=builder /workspace/apps/client/dist/client/ /usr/share/nginx/html/
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1:80/health || exit 1

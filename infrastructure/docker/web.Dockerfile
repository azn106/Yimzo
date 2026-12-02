# Build the Vite/React client as a static site, then serve it with nginx.
FROM node:22-bookworm-slim AS builder
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
WORKDIR /app

COPY apps/client/package.json ./package.json
RUN pnpm install --no-frozen-lockfile

COPY apps/client/ ./
RUN pnpm build

FROM nginx:1.27-alpine AS runner
COPY infrastructure/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1:80/health || exit 1

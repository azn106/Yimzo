FROM node:22-bookworm-slim AS builder
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
WORKDIR /app

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
COPY apps/client/package.json apps/client/
COPY apps/worker/package.json apps/worker/

RUN pnpm install --filter @yimsta/worker... --frozen-lockfile

COPY packages/config packages/config
COPY packages/shared packages/shared
COPY packages/contracts packages/contracts
COPY packages/db packages/db
COPY packages/domain packages/domain
COPY apps/worker apps/worker

RUN pnpm --filter @yimsta/config build \
 && pnpm --filter @yimsta/shared build \
 && pnpm --filter @yimsta/contracts build \
 && pnpm --filter @yimsta/db build \
 && pnpm --filter @yimsta/domain build \
 && pnpm --filter @yimsta/worker build

FROM node:22-bookworm-slim AS runner
ARG BGUTIL_POT_PROVIDER_VERSION=2.0.2
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg python3 python3-pip ca-certificates curl \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
 && chmod a+rx /usr/local/bin/yt-dlp \
 && python3 -m pip install --no-cache-dir --target /opt/yt-dlp-plugins \
      "bgutil-ytdlp-pot-provider==${BGUTIL_POT_PROVIDER_VERSION}" \
 && test -d /opt/yt-dlp-plugins/yt_dlp_plugins \
 && /usr/local/bin/yt-dlp --version \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app /app

CMD ["node", "apps/worker/dist/main.js"]

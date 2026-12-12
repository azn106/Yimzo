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
ARG YTDLP_VERSION=2026.12.06
ARG YTDLP_SHA256=72dc239eb5d7706361f166198753981d5353ef2d44672d0a5034a57ce595b26d
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg python3 python3-pip ca-certificates curl \
 && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp" -o /usr/local/bin/yt-dlp \
 && echo "${YTDLP_SHA256}  /usr/local/bin/yt-dlp" | sha256sum -c - \
 && chmod a+rx /usr/local/bin/yt-dlp \
 && python3 -m pip install --no-cache-dir --target /opt/yt-dlp-plugins \
      "yt-dlp==${YTDLP_VERSION}" \
      "bgutil-ytdlp-pot-provider==${BGUTIL_POT_PROVIDER_VERSION}" \
 && test -f /opt/yt-dlp-plugins/yt_dlp_plugins/extractor/getpot_bgutil.py \
 && PYTHONPATH=/opt/yt-dlp-plugins python3 -c "import yt_dlp_plugins.extractor.getpot_bgutil as plugin; assert plugin.__version__ == '${BGUTIL_POT_PROVIDER_VERSION}'" \
 && test "$(/usr/local/bin/yt-dlp --version)" = "${YTDLP_VERSION}" \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app /app

CMD ["node", "apps/worker/dist/main.js"]

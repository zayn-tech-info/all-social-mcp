# SocialMCP on Fly.io — API + worker, SQLite on a mounted volume at /data
FROM node:22-bookworm-slim AS base

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.7.0 --activate

FROM base AS build

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts

RUN pnpm install --frozen-lockfile
RUN pnpm -r --sort build

FROM base AS runtime

ENV NODE_ENV=production
ENV SOCIALMCP_ROOT=/app
ENV PORT=8080
ENV DATABASE_URL=file:/data/socialmcp.db

COPY --from=build /app /app

RUN chmod +x /app/scripts/start-fly.sh

# SQLite volume (Fly mounts a volume here)
VOLUME ["/data"]

EXPOSE 8080

CMD ["bash", "/app/scripts/start-fly.sh"]

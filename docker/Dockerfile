# syntax=docker/dockerfile:1.7
# Multi-stage build. Targets:
#   runtime  — app + worker (only .output/, non-root, no package manager)
#   migrate  — runs drizzle-kit migrations with the owner role
ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NUXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /src

FROM base AS deps
COPY package.json pnpm-lock.yaml .npmrc ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

FROM deps AS build
COPY . .
RUN pnpm nuxt prepare && pnpm build

FROM deps AS migrate
COPY drizzle.config.ts ./
COPY server/db ./server/db
USER node
# Call drizzle-kit directly: "pnpm exec" makes corepack fetch pnpm at runtime, which fails
# in production (no internet on the backend network, read-only filesystem).
CMD ["node", "node_modules/drizzle-kit/bin.cjs", "migrate"]

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 NUXT_TELEMETRY_DISABLED=1
RUN apk add --no-cache tini && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* /usr/local/bin/yarn*
WORKDIR /app
COPY --from=build --chown=node:node /src/.output ./.output
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", ".output/server/index.mjs"]

FROM node:22-alpine AS base
RUN apk add --no-cache openssl && corepack enable
WORKDIR /app

FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/db/prisma packages/db/prisma
COPY packages/crdt/package.json packages/crdt/package.json
COPY apps/worker/package.json apps/worker/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY packages/crdt packages/crdt
COPY apps/worker apps/worker
RUN pnpm --filter @collabdocs/shared build && \
    pnpm --filter @collabdocs/db build && \
    pnpm --filter @collabdocs/crdt build && \
    pnpm --filter @collabdocs/worker build

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/packages/shared ./packages/shared
COPY --from=build --chown=app:app /app/packages/db ./packages/db
COPY --from=build --chown=app:app /app/packages/crdt ./packages/crdt
COPY --from=build --chown=app:app /app/apps/worker ./apps/worker
USER app
CMD ["node", "apps/worker/dist/index.js"]

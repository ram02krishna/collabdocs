# Architecture Decision Records (ADRs)

## ADR-001: Strict TypeScript Monorepo with pnpm Workspaces

- **Context**: CollabDocs spans a Next.js web app, Express API, WebSocket gateway, background worker, and shared database/CRDT libraries.
- **Decision**: Use `pnpm` workspaces with a shared `tsconfig.base.json` enforcing `strict: true` and `noUncheckedIndexedAccess: true`, and centralize environment parsing in `@collabdocs/shared` via `loadConfig(schema)`.
- **Consequences**: Prevents drift across protocol constants, zod schemas, and error codes while catching undefined array/map indexing at compile time.

## ADR-002: TipTap v3 + `@tiptap/extension-collaboration-caret`

- **Context**: TipTap renamed its collaboration cursor extension from `@tiptap/extension-collaboration-cursor` in v2 to `@tiptap/extension-collaboration-caret` in v3, and added native React 19 support in v3.
- **Decision**: Target TipTap v3 with React 19 and pin exact dependency versions in `pnpm-lock.yaml`.
- **Consequences**: Avoids React 19 peer dependency conflicts and keeps collaboration cursor/caret behavior aligned with current TipTap documentation.

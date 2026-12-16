# Architecture Decision Records (ADRs)

## ADR-001: Strict TypeScript Monorepo with pnpm Workspaces

- **Context**: CollabDocs spans a Next.js web app, Express API, WebSocket gateway, background worker, and shared database/CRDT libraries.
- **Decision**: Use `pnpm` workspaces with a shared `tsconfig.base.json` enforcing `strict: true` and `noUncheckedIndexedAccess: true`, and centralize environment parsing in `@collabdocs/shared` via `loadConfig(schema)`.
- **Consequences**: Prevents drift across protocol constants, zod schemas, and error codes while catching undefined array/map indexing at compile time.

## ADR-002: TipTap v3 + `@tiptap/extension-collaboration-caret`

- **Context**: TipTap renamed its collaboration cursor extension from `@tiptap/extension-collaboration-cursor` in v2 to `@tiptap/extension-collaboration-caret` in v3, and added native React 19 support in v3.
- **Decision**: Target TipTap v3 with React 19 and pin exact dependency versions in `pnpm-lock.yaml`.
- **Consequences**: Avoids React 19 peer dependency conflicts and keeps collaboration cursor/caret behavior aligned with current TipTap documentation.

## ADR-003: Database Schema Refinements (`citext`, `family_id`, and Role Precedence)

- **Context**: Section 6 defines the core relational schema, while Phase 1/2/9 specify case-insensitive email lookups, refresh token family revocation on reuse, and explicit document-level permission overrides.
- **Decision**:
  1. Enable `citext` and `pgcrypto` in the initial migration and store `users.email` as `citext` for case-insensitive uniqueness.
  2. Add `family_id` (`uuid`) to `refresh_tokens` so reusing an already-rotated token revokes every token in that family in a single query.
  3. In `getEffectiveRole(userId, docId)`, an explicit `doc_permissions` row takes precedence over `workspace_members` so per-document downgrades (e.g., workspace `editor` downgraded to `viewer`) take effect immediately.
- **Consequences**: Simplifies auth queries, keeps token rotation reuse detection atomic, and makes per-document permission revocation/downgrade deterministic.

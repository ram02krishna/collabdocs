# CollabDocs REST API

All state-changing endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api/*` require the `X-Requested-With` header for CSRF protection. Authenticated endpoints read the `access_token` `httpOnly` cookie.

## Health

| Method | Path       | Auth | Description                                    |
| ------ | ---------- | ---- | ---------------------------------------------- |
| `GET`  | `/healthz` | None | Liveness probe (`200 { ok: true }`)            |
| `GET`  | `/readyz`  | None | Readiness probe checking Postgres connectivity |

## Authentication

| Method | Path                 | Auth                  | Description                                                 |
| ------ | -------------------- | --------------------- | ----------------------------------------------------------- |
| `POST` | `/api/auth/register` | Public (rate limited) | Create account + default workspace, set auth cookies        |
| `POST` | `/api/auth/login`    | Public (rate limited) | Verify credentials, set access (15m) + refresh (7d) cookies |
| `POST` | `/api/auth/refresh`  | Refresh cookie        | Rotate refresh token; reuse revokes entire token family     |
| `POST` | `/api/auth/logout`   | Optional              | Revoke refresh token and clear auth cookies                 |
| `GET`  | `/api/auth/me`       | Required              | Return authenticated user profile                           |

## Workspaces

| Method   | Path                                  | Min Role      | Description                                     |
| -------- | ------------------------------------- | ------------- | ----------------------------------------------- |
| `GET`    | `/api/workspaces`                     | Member        | List workspaces the user belongs to             |
| `POST`   | `/api/workspaces`                     | Authenticated | Create a new workspace (caller becomes `owner`) |
| `GET`    | `/api/workspaces/:id/members`         | Member        | List workspace members and roles                |
| `POST`   | `/api/workspaces/:id/members`         | Owner         | Invite/add a member by email with role          |
| `PATCH`  | `/api/workspaces/:id/members/:userId` | Owner         | Change a workspace member's role                |
| `DELETE` | `/api/workspaces/:id/members/:userId` | Owner / Self  | Remove a member (cannot remove last owner)      |

## Documents

| Method   | Path                      | Min Role          | Description                                                                                                                   |
| -------- | ------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/docs`               | Member            | List non-deleted documents (optional `?workspaceId=`; `?scope=shared` lists docs shared from workspaces you do not belong to) |
| `POST`   | `/api/docs`               | Workspace Editor+ | Create a document in a workspace                                                                                              |
| `GET`    | `/api/docs/:id`           | Viewer            | Fetch document metadata and caller's effective role                                                                           |
| `PATCH`  | `/api/docs/:id`           | Editor            | Rename or re-parent a document (parent must be in the same workspace and not create a cycle)                                  |
| `DELETE` | `/api/docs/:id`           | Owner             | Soft-delete a document and publish `doc_deleted`                                                                              |
| `POST`   | `/api/docs/:id/restore`   | Owner             | Restore a soft-deleted document                                                                                               |
| `POST`   | `/api/docs/:id/ws-ticket` | Viewer            | Mint a 60-second single-use WebSocket ticket JWT                                                                              |

## Document Permissions & Share Links

| Method   | Path                                | Min Role      | Description                                                             |
| -------- | ----------------------------------- | ------------- | ----------------------------------------------------------------------- |
| `GET`    | `/api/docs/:id/permissions`         | Owner         | List per-document user permissions                                      |
| `POST`   | `/api/docs/:id/permissions`         | Owner         | Grant per-document role (by `userId` or `email`)                        |
| `PATCH`  | `/api/docs/:id/permissions/:userId` | Owner         | Update per-document role and emit `role_changed`                        |
| `DELETE` | `/api/docs/:id/permissions/:userId` | Owner         | Revoke per-document override and emit `access_revoked`                  |
| `GET`    | `/api/docs/:id/share-links`         | Owner         | List active share links for a document                                  |
| `POST`   | `/api/docs/:id/share-links`         | Owner         | Create a share link, role viewer/commenter/editor only (raw token once) |
| `DELETE` | `/api/docs/:id/share-links/:linkId` | Owner         | Revoke a share link                                                     |
| `POST`   | `/api/share-links/:token/redeem`    | Authenticated | Redeem a valid share link to gain `doc_permissions`                     |

## Version History

| Method | Path                                  | Min Role | Description                                                 |
| ------ | ------------------------------------- | -------- | ----------------------------------------------------------- |
| `GET`  | `/api/docs/:id/versions`              | Viewer   | List auto and manual document versions                      |
| `GET`  | `/api/docs/:id/versions/:vid`         | Viewer   | Fetch version state (`stateBase64`) and `plainText` preview |
| `POST` | `/api/docs/:id/versions`              | Editor   | Snapshot current document state as a named manual version   |
| `POST` | `/api/docs/:id/versions/:vid/restore` | Editor   | Restore version forward onto live gateway room / document   |

## Uploads (MinIO / S3)

| Method | Path                   | Min Role | Description                                                        |
| ------ | ---------------------- | -------- | ------------------------------------------------------------------ |
| `POST` | `/api/uploads/presign` | Editor   | Validate MIME/size (<=5 MB), insert `assets`, return presigned PUT |
| `GET`  | `/api/uploads/resolve` | Viewer   | Return short-lived presigned GET URL for a document `objectKey`    |

## Comments

| Method | Path                                  | Min Role  | Description                                             |
| ------ | ------------------------------------- | --------- | ------------------------------------------------------- |
| `GET`  | `/api/docs/:id/comments`              | Viewer    | List anchored comments and replies                      |
| `POST` | `/api/docs/:id/comments`              | Commenter | Create anchored comment or reply (`Y.RelativePosition`) |
| `POST` | `/api/docs/:id/comments/:cid/resolve` | Commenter | Toggle comment thread resolved state                    |

## Search

| Method | Path            | Min Role      | Description                                                    |
| ------ | --------------- | ------------- | -------------------------------------------------------------- |
| `GET`  | `/api/search?q` | Authenticated | Full-text Postgres `tsvector` search scoped to accessible docs |

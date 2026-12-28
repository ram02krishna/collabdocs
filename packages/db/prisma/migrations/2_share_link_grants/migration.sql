-- Remembers which share link created a grant, so revoking the link can undo it.
ALTER TABLE "doc_permissions" ADD COLUMN "share_link_id" UUID;
ALTER TABLE "doc_permissions" ADD COLUMN "role_before_link" TEXT;

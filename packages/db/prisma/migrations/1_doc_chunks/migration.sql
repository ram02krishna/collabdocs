CREATE EXTENSION IF NOT EXISTS "vector";

CREATE TABLE "doc_chunks" (
    id BIGSERIAL NOT NULL,
    doc_id UUID NOT NULL,
    position INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding vector(768) NOT NULL,
    CONSTRAINT "doc_chunks_pkey" PRIMARY KEY (id)
);

CREATE TABLE "doc_index" (
    doc_id UUID NOT NULL,
    content_hash TEXT NOT NULL,
    indexed_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doc_index_pkey" PRIMARY KEY (doc_id)
);

CREATE INDEX "doc_chunks_doc_idx" ON "doc_chunks" (doc_id);

ALTER TABLE "doc_chunks" ADD CONSTRAINT "doc_chunks_doc_id_fkey" FOREIGN KEY (doc_id) REFERENCES "documents"(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "doc_index" ADD CONSTRAINT "doc_index_doc_id_fkey" FOREIGN KEY (doc_id) REFERENCES "documents"(id) ON DELETE CASCADE ON UPDATE CASCADE;

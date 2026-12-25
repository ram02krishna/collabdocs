"""The two halves of RAG: turning text into vectors, and answering from retrieved text."""

CHUNK_CHARS = 1500
CHUNK_OVERLAP = 200


def chunk_text(text: str, size: int = CHUNK_CHARS, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Splits text into overlapping pieces, preferring to cut at a line or word break.

    Overlap keeps a sentence that straddles a cut readable in at least one piece.
    """
    text = text.strip()
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            cut = max(text.rfind("\n", start + size // 2, end), text.rfind(" ", start + size // 2, end))
            if cut > 0:
                end = cut
        piece = text[start:end].strip()
        if piece:
            chunks.append(piece)
        if end == len(text):
            break
        start = max(end - overlap, start + 1)
    return chunks

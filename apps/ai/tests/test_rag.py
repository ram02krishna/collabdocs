from app.rag import chunk_text


def test_short_text_is_one_chunk():
    assert chunk_text("hello world") == ["hello world"]


def test_long_text_is_split_with_overlap_and_nothing_lost():
    words = [f"w{i}" for i in range(1000)]
    chunks = chunk_text(" ".join(words), size=500, overlap=100)
    assert all(len(c) <= 500 for c in chunks)
    assert set(words) <= set(" ".join(chunks).split())
    assert chunks[0].split()[-1] in chunks[1].split()

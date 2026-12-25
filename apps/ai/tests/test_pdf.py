from types import SimpleNamespace

from test_summarize import HEADERS, client  # noqa: F401

from app.main import app, get_client


def test_documents_a_pdf_and_rejects_other_files(client):  # noqa: F811
    reply = '{"title": "Spec", "blocks": [{"type": "paragraph", "text": "Hi", "items": []}]}'

    async def generate_content(**_kwargs):
        return SimpleNamespace(text=reply)

    app.dependency_overrides[get_client] = lambda: SimpleNamespace(
        aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    )
    ok = client.post("/document-pdf", content=b"%PDF-1.7 x", headers=HEADERS)
    assert ok.json()["title"] == "Spec"
    assert client.post("/document-pdf", content=b"hello", headers=HEADERS).status_code == 400

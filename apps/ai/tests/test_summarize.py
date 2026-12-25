from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from google.genai import errors

from app import main
from app.main import app, get_client

HEADERS = {"x-internal-secret": "s3cret"}
BODY = {"title": "Plan", "text": "Ship on Friday."}


def fake_client(reply: str):
    async def generate_content(**_kwargs):
        return SimpleNamespace(text=reply)

    return SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AI_INTERNAL_SECRET", "s3cret")
    yield TestClient(app)
    app.dependency_overrides.clear()


def use_reply(reply: str) -> None:
    app.dependency_overrides[get_client] = lambda: fake_client(reply)


def test_returns_the_model_summary(client):
    use_reply('{"summary": "Ship Friday.", "key_points": ["Deadline is Friday"]}')
    res = client.post("/summarize", json=BODY, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["key_points"] == ["Deadline is Friday"]


def test_rejects_a_wrong_secret(client):
    use_reply("{}")
    assert client.post("/summarize", json=BODY).status_code == 403


def test_reports_a_malformed_model_reply(client):
    use_reply("not json")
    assert client.post("/summarize", json=BODY, headers=HEADERS).status_code == 502


def test_embeds_each_chunk_of_a_document(client):
    async def embed_content(*, contents, **_kwargs):
        return SimpleNamespace(embeddings=[SimpleNamespace(values=[0.5]) for _ in contents])

    app.dependency_overrides[get_client] = lambda: SimpleNamespace(
        aio=SimpleNamespace(models=SimpleNamespace(embed_content=embed_content))
    )
    res = client.post("/embed-document", json={"title": "T", "text": "word " * 800}, headers=HEADERS)
    assert res.status_code == 200
    assert len(res.json()["chunks"]) == 3


def test_answers_with_the_sources_the_model_used(client):
    use_reply('{"answer": "Friday.", "used_sources": [1]}')
    body = {"question": "When?", "sources": [{"title": "Plan", "content": "Ship Friday."}]}
    res = client.post("/answer", json=body, headers=HEADERS)
    assert res.json() == {"answer": "Friday.", "used_sources": [1]}


def test_falls_back_when_the_main_model_is_overloaded(client, monkeypatch):
    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(main.asyncio, "sleep", no_wait)
    tried = []

    async def generate_content(*, model, **_kwargs):
        tried.append(model)
        if model == main.MODEL:
            raise errors.APIError(503, {"error": {"message": "busy"}})
        return SimpleNamespace(text='{"summary": "ok", "key_points": []}')

    app.dependency_overrides[get_client] = lambda: SimpleNamespace(
        aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    )
    res = client.post("/summarize", json=BODY, headers=HEADERS)
    assert res.status_code == 200
    assert tried == [main.MODEL, main.MODEL, main.FALLBACK_MODEL]


@pytest.mark.parametrize(
    "raw", ['"my-model"', "models/my-model", "GEMINI_MODEL=my-model", " my-model  # note"]
)
def test_forgives_common_model_name_typos(monkeypatch, raw):
    monkeypatch.setenv("GEMINI_MODEL", raw)
    assert main.model_name("GEMINI_MODEL", "other") == "my-model"

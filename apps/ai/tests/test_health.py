from fastapi.testclient import TestClient

from app.main import app


def test_root_allows_get_and_head():
    client = TestClient(app)

    get_res = client.get("/")
    assert get_res.status_code == 200
    assert get_res.json() == {"ok": True, "service": "collabdocs-ai", "health": "/healthz"}

    head_res = client.head("/")
    assert head_res.status_code == 200
    assert head_res.content == b""


def test_healthz_allows_get_and_head():
    client = TestClient(app)

    get_res = client.get("/healthz")
    assert get_res.status_code == 200
    assert get_res.json() == {"ok": True}

    head_res = client.head("/healthz")
    assert head_res.status_code == 200
    assert head_res.content == b""

from types import SimpleNamespace

from test_summarize import HEADERS, client  # noqa: F401

from app.main import app, get_client


def use_models(**methods) -> None:
    app.dependency_overrides[get_client] = lambda: SimpleNamespace(
        aio=SimpleNamespace(models=SimpleNamespace(**methods))
    )


def test_streams_the_rewritten_text(client):  # noqa: F811
    async def generate_content_stream(**_kwargs):
        async def chunks():
            for piece in ["Hello ", "there."]:
                yield SimpleNamespace(text=piece)

        return chunks()

    use_models(generate_content_stream=generate_content_stream)
    res = client.post("/rewrite", json={"text": "hi", "action": "improve"}, headers=HEADERS)
    assert res.status_code == 200
    assert res.text == "Hello there."


def test_drops_edges_that_point_nowhere(client):  # noqa: F811
    reply = (
        '{"nodes": [{"id": "a", "label": "Start", "kind": "ellipse"}],'
        ' "edges": [{"source": "a", "target": "ghost", "label": ""}]}'
    )

    async def generate_content(**_kwargs):
        return SimpleNamespace(text=reply)

    use_models(generate_content=generate_content)
    res = client.post("/diagram", json={"prompt": "login"}, headers=HEADERS)
    assert res.json()["edges"] == []

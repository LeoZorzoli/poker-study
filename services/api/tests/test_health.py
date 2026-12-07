from fastapi.testclient import TestClient

from poker_api import __version__
from poker_api.main import app

client = TestClient(app)


def test_health_ok() -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "version": __version__}

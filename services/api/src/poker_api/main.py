"""Punto de entrada de la API.

Por ahora solo expone /health. Auth, sync y telemetría llegan en la sección 4
del roadmap (docs/ROADMAP.md).
"""

from fastapi import FastAPI
from pydantic import BaseModel

from poker_api import __version__

app = FastAPI(title="Poker Study API", version=__version__)


class Health(BaseModel):
    status: str
    version: str


@app.get("/health")
def health() -> Health:
    """Chequeo de vida para el deploy y el monitoreo."""
    return Health(status="ok", version=__version__)

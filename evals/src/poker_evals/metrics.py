"""Métricas básicas de los evals.

La primera es la que define el gate de CI: qué proporción de las respuestas
del coach coincide con la acción correcta que calculó el motor.
"""

from collections.abc import Sequence


def accuracy(predicted: Sequence[str], expected: Sequence[str]) -> float:
    """Proporción de aciertos entre dos listas de acciones del mismo largo."""
    if len(predicted) != len(expected):
        raise ValueError(f"largos distintos: {len(predicted)} vs {len(expected)}")
    if not expected:
        return 0.0
    hits = sum(p == e for p, e in zip(predicted, expected, strict=True))
    return hits / len(expected)

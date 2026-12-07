import pytest

from poker_evals.metrics import accuracy


def test_accuracy_counts_hits() -> None:
    assert accuracy(["fold", "call", "raise"], ["fold", "call", "fold"]) == pytest.approx(2 / 3)


def test_accuracy_empty_is_zero() -> None:
    assert accuracy([], []) == 0.0


def test_accuracy_rejects_different_lengths() -> None:
    with pytest.raises(ValueError):
        accuracy(["fold"], [])

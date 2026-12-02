"""Compare two sweeps log by log.

The paired analysis compares two conditions inside one sweep. Experiments
need the other direction: the same condition and model under two prompt
variants, which live in two sweeps. Runs are paired on (provider, model,
condition, log), so only logs both sweeps answered count, and the test is the
same exact McNemar used everywhere else.
"""

from __future__ import annotations

import sqlite3
from collections import defaultdict

from .analysis import exact_mcnemar, wilson_interval

COLUMNS = """
    sweep_id, provider, model, condition, log_name, true_fault, predicted_fault,
    correct, malformed, api_error, evidence_score, input_tokens, output_tokens
"""


def _runs(conn: sqlite3.Connection, sweep_id: str) -> dict[tuple, dict]:
    """The latest successful run per (provider, model, condition, log) in a sweep."""
    rows = conn.execute(
        f"SELECT {COLUMNS} FROM runs WHERE sweep_id = ? AND api_error = 0 ORDER BY id",
        (sweep_id,),
    ).fetchall()
    return {(row["provider"], row["model"], row["condition"], row["log_name"]): dict(row) for row in rows}


def _rate(hits: int, n: int) -> dict:
    return {"k": hits, "n": n, "rate": round(hits / n, 4) if n else None, "ci95": wilson_interval(hits, n)}


def _mean(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 4) if values else None


def compare_sweeps(conn: sqlite3.Connection, sweep_a: str, sweep_b: str) -> dict:
    """Paired accuracy, false alarms and changed answers, per model and condition."""
    runs_a, runs_b = _runs(conn, sweep_a), _runs(conn, sweep_b)
    shared = sorted(set(runs_a) & set(runs_b))

    groups: dict[tuple, list[tuple[dict, dict]]] = defaultdict(list)
    for key in shared:
        groups[key[:3]].append((runs_a[key], runs_b[key]))

    results = []
    for (provider, model, condition), pairs in sorted(groups.items()):
        correct_a = sum(1 for a, _ in pairs if a["correct"] == 1)
        correct_b = sum(1 for _, b in pairs if b["correct"] == 1)
        only_a = sum(1 for a, b in pairs if a["correct"] == 1 and b["correct"] != 1)
        only_b = sum(1 for a, b in pairs if a["correct"] != 1 and b["correct"] == 1)
        healthy = [(a, b) for a, b in pairs if a["true_fault"] == "no_fault"]
        n = len(pairs)
        changed = [
            {
                "log_name": a["log_name"],
                "true_fault": a["true_fault"],
                "predicted_a": a["predicted_fault"],
                "predicted_b": b["predicted_fault"],
                "correct_a": a["correct"] == 1,
                "correct_b": b["correct"] == 1,
            }
            for a, b in pairs
            if a["predicted_fault"] != b["predicted_fault"]
        ]
        results.append(
            {
                "provider": provider,
                "model": model,
                "condition": condition,
                "n_pairs": n,
                "accuracy_a": _rate(correct_a, n),
                "accuracy_b": _rate(correct_b, n),
                "delta": round((correct_b - correct_a) / n, 4) if n else None,
                "only_a": only_a,
                "only_b": only_b,
                "p": round(exact_mcnemar(only_a, only_b), 4),
                "false_alarms_a": _rate(sum(1 for a, _ in healthy if a["predicted_fault"] != "no_fault"), len(healthy)),
                "false_alarms_b": _rate(sum(1 for _, b in healthy if b["predicted_fault"] != "no_fault"), len(healthy)),
                "malformed_a": sum(a["malformed"] for a, _ in pairs),
                "malformed_b": sum(b["malformed"] for _, b in pairs),
                "evidence_a": _mean([a["evidence_score"] for a, _ in pairs if a["evidence_score"] is not None]),
                "evidence_b": _mean([b["evidence_score"] for _, b in pairs if b["evidence_score"] is not None]),
                "tokens_in_a": _mean([a["input_tokens"] or 0 for a, _ in pairs]),
                "tokens_in_b": _mean([b["input_tokens"] or 0 for _, b in pairs]),
                "changed": changed,
            }
        )

    return {
        "sweep_a": sweep_a,
        "sweep_b": sweep_b,
        "n_runs_a": len(runs_a),
        "n_runs_b": len(runs_b),
        "n_shared": len(shared),
        "only_in_a": len(set(runs_a) - set(runs_b)),
        "only_in_b": len(set(runs_b) - set(runs_a)),
        "groups": results,
    }

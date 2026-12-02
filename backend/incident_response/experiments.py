"""Experiments: a grid of prompt variants, run as one sweep per variant.

A sweep holds the prompt fixed and compares models and conditions. Several of
the questions left for the final report change the prompt instead: does the
spread-versus-clustered hint matter, does a latency range stop false alarms?
An experiment answers those by running the same logs, models and conditions
once per combination of the factors being varied, so every pair of variants
can be compared log by log.
"""

from __future__ import annotations

import itertools
import uuid
from dataclasses import asdict, dataclass

from . import db
from .evaluation import run_sweep_stream

# Each factor's levels, default level first. Only prompt options that leave
# the model call count unchanged belong here, so variants stay comparable.
FACTORS: dict[str, tuple[bool, ...]] = {
    "hint": (True, False),
    "latency_range": (False, True),
}

FACTOR_LABELS: dict[str, dict[bool, str]] = {
    "hint": {True: "spread hint", False: "no hint"},
    "latency_range": {False: "45ms baseline", True: "latency range"},
}

MAX_VARIANTS = 8


@dataclass(frozen=True)
class Variant:
    """One cell of the grid: a full setting of every factor."""

    hint: bool = True
    latency_range: bool = False

    @property
    def key(self) -> str:
        return ",".join(f"{name}={int(getattr(self, name))}" for name in FACTORS)

    @property
    def label(self) -> str:
        return " · ".join(FACTOR_LABELS[name][getattr(self, name)] for name in FACTORS)

    @property
    def is_default(self) -> bool:
        return all(getattr(self, name) == levels[0] for name, levels in FACTORS.items())

    def to_dict(self) -> dict:
        return {**asdict(self), "key": self.key, "label": self.label}

    @classmethod
    def from_dict(cls, data: dict) -> "Variant":
        return cls(**{name: bool(data.get(name, levels[0])) for name, levels in FACTORS.items()})


def expand_grid(vary: list[str] | tuple[str, ...]) -> list[Variant]:
    """Every combination of the varied factors, others held at their default.

    The all-default variant always comes first, so it is the natural baseline
    for the comparisons that follow.
    """
    unknown = [name for name in vary if name not in FACTORS]
    if unknown:
        raise ValueError(f"unknown factor(s): {', '.join(unknown)} (have: {', '.join(FACTORS)})")
    names = [name for name in FACTORS if name in vary]
    variants = [Variant(**dict(zip(names, levels))) for levels in itertools.product(*(FACTORS[n] for n in names))]
    if len(variants) > MAX_VARIANTS:
        raise ValueError(f"{len(variants)} variants is more than the limit of {MAX_VARIANTS}")
    return variants


def experiment_size(n_logs: int, n_arms: int, n_conditions: int, n_variants: int) -> int:
    """Model calls the experiment will make, one per log, arm, condition and variant."""
    return n_logs * n_arms * n_conditions * n_variants


# --------------------------------------------------------------------------
# Running an experiment
# --------------------------------------------------------------------------


def run_experiment_stream(
    records,
    arms,
    conn,
    variants: list[Variant],
    conditions,
    name: str = "",
    experiment_id: str | None = None,
    spec: dict | None = None,
):
    """Run one sweep per variant, yielding the sweep events tagged with the variant.

    Each variant's sweep is registered before it starts, so an experiment that
    stops partway still shows the variants it finished.
    """
    experiment_id = experiment_id or uuid.uuid4().hex[:12]
    db.create_experiment(conn, experiment_id, name or f"experiment {experiment_id}", spec or {})
    total = experiment_size(len(records), len(arms), len(conditions), len(variants))
    yield {
        "type": "experiment_start",
        "experiment_id": experiment_id,
        "total": total,
        "variants": [variant.to_dict() for variant in variants],
    }

    done_before = 0
    status = "done"
    try:
        for position, variant in enumerate(variants):
            sweep_id = uuid.uuid4().hex[:12]
            db.add_experiment_sweep(conn, experiment_id, sweep_id, position, variant.to_dict())
            yield {
                "type": "variant_start",
                "experiment_id": experiment_id,
                "position": position,
                "variant": variant.to_dict(),
                "sweep_id": sweep_id,
            }
            completed = 0
            for event in run_sweep_stream(
                records,
                arms,
                conn,
                conditions=conditions,
                sweep_id=sweep_id,
                hint=variant.hint,
                latency_range=variant.latency_range,
            ):
                if "completed" in event:
                    completed = event["completed"]
                yield {
                    **event,
                    "experiment_id": experiment_id,
                    "variant_key": variant.key,
                    "position": position,
                    "experiment_completed": done_before + completed,
                    "experiment_total": total,
                }
            done_before += plan_per_variant(len(records), len(arms), len(conditions))
            yield {"type": "variant_done", "experiment_id": experiment_id, "position": position, "sweep_id": sweep_id}
    except GeneratorExit:
        # The caller stopped reading: the experiment did not finish.
        status = "stopped"
        raise
    except Exception:
        status = "failed"
        raise
    finally:
        db.finish_experiment(conn, experiment_id, status)
    yield {"type": "experiment_done", "experiment_id": experiment_id, "completed": done_before, "total": total}


def plan_per_variant(n_logs: int, n_arms: int, n_conditions: int) -> int:
    return experiment_size(n_logs, n_arms, n_conditions, 1)

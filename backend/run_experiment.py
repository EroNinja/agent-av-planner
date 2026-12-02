#!/usr/bin/env python
"""Run the same logs under every combination of prompt variants.

    python run_experiment.py --vary hint,latency_range --arms groq:openai/gpt-oss-20b --noise noisy --limit 20

Each variant becomes its own sweep. Afterwards every variant is compared with
the first (all-default) one, log by log, and the sweep ids are printed so they
can go to analyze.py or export_report.py as well.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

from evaluate import parse_arms
from incident_response.comparison import compare_sweeps
from incident_response.conditions import ALL_CONDITIONS, CONDITIONS
from incident_response.db import connect, init_db
from incident_response.evaluation import select_logs
from incident_response.experiments import FACTORS, expand_grid, experiment_size, run_experiment_stream
from incident_response.log_generator import discover_logs
from incident_response.taxonomy import COMPOUND_FAULTS, FAULT_TYPES

BACKEND_DIR = Path(__file__).resolve().parent


def _pct(stat: dict) -> str:
    return "  n/a" if stat["rate"] is None else f"{stat['rate'] * 100:5.1f}%"


def main() -> None:
    load_dotenv()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--vary", default="hint,latency_range", help=f"factors to vary (have: {', '.join(FACTORS)})")
    parser.add_argument("--arms", default="mock:", help="comma-separated provider:model pairs")
    parser.add_argument("--conditions", default=",".join(CONDITIONS))
    parser.add_argument("--name", default="", help="a name to find the experiment by later")
    parser.add_argument("--logs-dir", type=Path, default=BACKEND_DIR / "logs")
    parser.add_argument("--limit", type=int, default=0, help="cap the logs, balanced across faults (0 = all)")
    parser.add_argument("--faults", default="", help="comma-separated fault types to keep")
    parser.add_argument("--noise", choices=("all", "clean", "noisy"), default="all")
    parser.add_argument("--db", type=Path, default=BACKEND_DIR / "data" / "runs.db")
    parser.add_argument("--yes", action="store_true", help="skip the confirmation for large experiments")
    args = parser.parse_args()

    try:
        variants = expand_grid([name.strip() for name in args.vary.split(",") if name.strip()])
    except ValueError as exc:
        sys.exit(str(exc))

    faults = [name.strip() for name in args.faults.split(",") if name.strip()]
    unknown = [name for name in faults if name not in FAULT_TYPES + COMPOUND_FAULTS]
    if unknown:
        sys.exit(f"unknown fault type(s) in --faults: {', '.join(unknown)}")
    noise = {"all": None, "clean": False, "noisy": True}[args.noise]
    records = select_logs(discover_logs(args.logs_dir), limit=args.limit, faults=faults, noise=noise)
    if not records:
        sys.exit(f"no logs match in {args.logs_dir} -- run generate_logs.py --suite first")

    conditions = [name.strip() for name in args.conditions.split(",") if name.strip()]
    for condition in conditions:
        if condition not in ALL_CONDITIONS:
            sys.exit(f"unknown condition '{condition}'")
    arms = parse_arms(args.arms)

    total = experiment_size(len(records), len(arms), len(conditions), len(variants))
    print(f"{len(variants)} variant(s) x {len(records)} logs x {len(arms)} arm(s) x {len(conditions)} condition(s) = {total} model calls")
    for variant in variants:
        print(f"  - {variant.label}")
    if total > 400 and not args.yes and input("Continue? [y/N] ").strip().lower() != "y":
        sys.exit("cancelled")

    conn = connect(args.db)
    init_db(conn)
    spec = {
        "vary": args.vary,
        "arms": [arm.key for arm in arms],
        "conditions": conditions,
        "limit": args.limit,
        "faults": faults,
        "noise": args.noise,
        "n_logs": len(records),
    }
    sweeps: list[tuple[str, str]] = []
    experiment_id = None
    for event in run_experiment_stream(records, arms, conn, variants, conditions, name=args.name, spec=spec):
        kind = event["type"]
        if kind == "experiment_start":
            experiment_id = event["experiment_id"]
            print(f"\nExperiment {experiment_id}")
        elif kind == "variant_start":
            sweeps.append((event["sweep_id"], event["variant"]["label"]))
            print(f"\n=== {event['variant']['label']}  (sweep {event['sweep_id']}) ===")
        elif kind == "arm_failed":
            print(f"!!! {event['arm']} skipped: {event['error']}")
        elif kind == "cell":
            mark = "FAIL" if event["api_error"] else ("ok  " if event["correct"] else "MISS")
            print(
                f"  [{event['experiment_completed']:>4}/{event['experiment_total']}] {mark} "
                f"{event['log_name']:<28} {event['condition']:<13} -> {event['predicted_fault']}"
            )

    if len(sweeps) < 2:
        print(f"\nDone. Sweep: {sweeps[0][0] if sweeps else 'none'}")
        return

    base_id, base_label = sweeps[0]
    print(f"\n=== Compared with: {base_label} ===")
    print("    accuracy base -> variant, p = exact McNemar on the paired logs, fa = false alarms on no_fault")
    for sweep_id, label in sweeps[1:]:
        print(f"\n{label}  (sweep {sweep_id})")
        for group in compare_sweeps(conn, base_id, sweep_id)["groups"]:
            print(
                f"  {group['model']:<28} {group['condition']:<20} {_pct(group['accuracy_a'])} -> {_pct(group['accuracy_b'])}"
                f"   p={group['p']:.3f}   fa {_pct(group['false_alarms_a'])} -> {_pct(group['false_alarms_b'])}"
                f"   changed {len(group['changed'])}/{group['n_pairs']}"
            )
    print(f"\nExperiment {experiment_id}. Sweeps: {','.join(sweep for sweep, _ in sweeps)}")


if __name__ == "__main__":
    main()

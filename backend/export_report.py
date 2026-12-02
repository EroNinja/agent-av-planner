#!/usr/bin/env python
"""Export sweep results as a table for the written report.

    python export_report.py                                  # latest sweep, Markdown, to stdout
    python export_report.py --sweeps id1,id2 --format latex  # several sweeps, LaTeX
    python export_report.py --format csv --output outputs/table1.csv

Numbers come from the same analysis as analyze.py and the dashboard.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from incident_response.analysis import analyze
from incident_response.db import connect, init_db, latest_sweep
from incident_response.report import FORMATS

BACKEND_DIR = Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sweeps", default="", help="comma-separated sweep ids (default: latest)")
    parser.add_argument("--format", choices=sorted(FORMATS), default="markdown")
    parser.add_argument("--output", type=Path, help="write to this file instead of stdout")
    parser.add_argument("--db", type=Path, default=BACKEND_DIR / "data" / "runs.db")
    args = parser.parse_args()

    conn = connect(args.db)
    init_db(conn)
    sweep_ids = [item.strip() for item in args.sweeps.split(",") if item.strip()]
    if not sweep_ids:
        latest = latest_sweep(conn)
        if latest is None:
            sys.exit("no sweeps recorded yet -- run evaluate.py first")
        sweep_ids = [latest]

    result = analyze(conn, sweep_ids)
    if not result["arms"]:
        sys.exit(f"no successful runs found for sweep(s): {', '.join(sweep_ids)}")

    text = FORMATS[args.format](result)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(text, encoding="utf-8")
        print(f"Wrote {args.format} table for {len(sweep_ids)} sweep(s) to {args.output}")
    else:
        print(text, end="")


if __name__ == "__main__":
    main()

"""Offline checks for the report table export.

Run from backend/. No network.
"""

import csv
import io
import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, ".")

from incident_response import db
from incident_response.analysis import analyze
from incident_response.evaluation import Arm, run_sweep_stream
from incident_response.log_generator import discover_logs, generate_suite
from incident_response.report import COLUMNS, HEADERS, table_rows, to_csv, to_latex, to_markdown
from incident_response.taxonomy import FAULT_TYPES

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    generate_suite(tmp / "logs", FAULT_TYPES, runs_per_fault=2, noise=True)
    records = discover_logs(tmp / "logs")
    db_path = tmp / "runs.db"
    conn = db.connect(db_path)
    db.init_db(conn)
    events = list(
        run_sweep_stream(records, [Arm("mock", "mock-heuristic")], conn, conditions=["single_agent", "pipeline", "pipeline_no_spacing"])
    )
    sweep_id = events[-1]["sweep_id"]
    result = analyze(conn, [sweep_id])

    rows = table_rows(result)
    check("one row per condition", [row["method"] for row in rows] == ["Baseline A (raw log)", "Pipeline (summary)", "Pipeline, no spacing fields"], [r["method"] for r in rows])
    check("every row covers all 8 logs", all(row["n"] == 8 for row in rows))
    check("baseline has no p against itself", rows[0]["p_vs_baseline"] is None)
    check("pipeline has a paired p", rows[1]["p_vs_baseline"] == result["arms"][0]["paired"]["correct"]["p"])
    check("extra condition has a paired p", rows[2]["p_vs_baseline"] is not None)
    check("accuracy matches the analysis", rows[1]["accuracy"] == result["arms"][0]["pipeline"]["accuracy"]["rate"])
    check("macro F1 is carried over", rows[1]["macro_f1"] == result["arms"][0]["pipeline"]["confusion"]["macro_f1"])

    markdown = to_markdown(result)
    lines = markdown.splitlines()
    check("markdown header has every column", lines[0].count("|") == len(HEADERS) + 1)
    check("markdown has a row per condition", sum(1 for line in lines if line.startswith("| mock-heuristic")) == 3)
    check("markdown names the sweep", sweep_id in markdown)
    check("markdown shows the interval", "[" in lines[2] and "%" in lines[2])

    parsed = list(csv.DictReader(io.StringIO(to_csv(result))))
    check("csv has the documented columns", list(parsed[0].keys()) == COLUMNS)
    check("csv has a row per condition", len(parsed) == 3)
    check("csv keeps raw rates", float(parsed[1]["accuracy"]) == rows[1]["accuracy"])

    latex = to_latex(result)
    check("latex is a tabular", latex.startswith(r"\begin{tabular}") and latex.rstrip().endswith(r"\end{tabular}"))
    check("latex escapes percent signs", r"\%" in latex and "% " not in latex.replace(r"\%", ""))
    check("latex has no unicode dash", "—" not in latex)
    check("latex has a row per condition", latex.count(r"\\") == 4)

    empty = to_markdown({"sweep_ids": [], "arms": []})
    check("no arms gives just the header", len([line for line in empty.splitlines() if line.startswith("|")]) == 2)
    conn.close()

    out = tmp / "table.csv"
    done = subprocess.run(
        [sys.executable, "export_report.py", "--db", str(db_path), "--sweeps", sweep_id, "--format", "csv", "--output", str(out)],
        capture_output=True,
        text=True,
    )
    check("cli writes the file", done.returncode == 0 and out.read_text().startswith("model,"), done.stderr[-200:])
    done = subprocess.run(
        [sys.executable, "export_report.py", "--db", str(db_path), "--sweeps", "missing"], capture_output=True, text=True
    )
    check("cli fails clearly on an unknown sweep", done.returncode != 0 and "missing" in done.stderr, done.stderr[-200:])

print("\nFAILED: " + ", ".join(fails) if fails else "\nALL REPORT EXPORT CHECKS PASSED")
sys.exit(1 if fails else 0)

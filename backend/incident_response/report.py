"""Turn an analysis result into tables for the written report.

`analysis.analyze()` returns nested dictionaries built for the dashboard. The
final report needs the same numbers as flat tables, with confidence intervals
and paired p-values written out, so they can be pasted in without retyping
any figure by hand. Rendering is kept separate from the statistics so the two
can never disagree.
"""

from __future__ import annotations

import csv
import io

CONDITION_NAMES = {
    "single_agent": "Baseline A (raw log)",
    "pipeline": "Pipeline (summary)",
    "pipeline_no_spacing": "Pipeline, no spacing fields",
    "tool_agent": "Tool-using agent",
}

COLUMNS = [
    "model",
    "requests",
    "method",
    "n",
    "accuracy",
    "accuracy_ci95",
    "strict",
    "meets_proposal",
    "grounded",
    "macro_f1",
    "malformed",
    "truncated",
    "tokens_in",
    "tokens_out",
    "p_vs_baseline",
]


def _rate(stat: dict | None) -> float | None:
    return None if not stat else stat.get("rate")


def _ci(stat: dict | None) -> tuple[float, float] | None:
    interval = (stat or {}).get("ci95")
    return tuple(interval) if interval else None


def table_rows(result: dict) -> list[dict]:
    """One row per (model, log length, condition), in a stable order."""
    rows: list[dict] = []
    for arm in result.get("arms", []):
        conditions = [("single_agent", arm["single_agent"], None), ("pipeline", arm["pipeline"], arm["paired"]["correct"])]
        conditions += [(name, other["summary"], other["vs_single"]) for name, other in arm.get("others", {}).items()]
        for name, summary, paired in conditions:
            n = summary["accuracy"]["n"]
            if not n:
                continue
            confusion = summary.get("confusion") or {}
            rows.append(
                {
                    "model": arm["model"],
                    "requests": arm.get("request_count"),
                    "method": CONDITION_NAMES.get(name, name),
                    "n": n,
                    "accuracy": _rate(summary["accuracy"]),
                    "accuracy_ci95": _ci(summary["accuracy"]),
                    "strict": _rate(summary["strict"]),
                    "meets_proposal": _rate(summary["meets_proposal"]),
                    "grounded": _rate(summary["grounded"]),
                    "macro_f1": confusion.get("macro_f1"),
                    "malformed": summary.get("malformed", 0),
                    "truncated": summary.get("truncated", 0),
                    "tokens_in": summary.get("mean_input_tokens"),
                    "tokens_out": summary.get("mean_output_tokens"),
                    "p_vs_baseline": None if paired is None else paired["p"],
                }
            )
    return rows


def _pct(value: float | None) -> str:
    return "n/a" if value is None else f"{value * 100:.1f}%"


def _interval(value: tuple[float, float] | None) -> str:
    return "n/a" if value is None else f"[{value[0] * 100:.0f}, {value[1] * 100:.0f}]"


def _number(value: float | None, digits: int = 0) -> str:
    return "n/a" if value is None else f"{value:,.{digits}f}"


def _p(value: float | None) -> str:
    if value is None:
        return "—"
    return "<0.001" if value < 0.001 else f"{value:.3f}"


def _display(row: dict) -> list[str]:
    return [
        row["model"],
        "—" if row["requests"] is None else str(row["requests"]),
        row["method"],
        str(row["n"]),
        f"{_pct(row['accuracy'])} {_interval(row['accuracy_ci95'])}",
        _pct(row["strict"]),
        _pct(row["meets_proposal"]),
        _pct(row["grounded"]),
        _number(row["macro_f1"], 3),
        f"{row['malformed']} ({row['truncated']} cut off)" if row["truncated"] else str(row["malformed"]),
        f"{_number(row['tokens_in'])} / {_number(row['tokens_out'])}",
        _p(row["p_vs_baseline"]),
    ]


HEADERS = [
    "Model",
    "Requests",
    "Method",
    "n",
    "Accuracy [95% CI]",
    "Strict",
    "Proposal",
    "Grounded",
    "Macro F1",
    "Malformed",
    "Tokens in / out",
    "p vs A",
]


def to_markdown(result: dict) -> str:
    rows = table_rows(result)
    lines = ["| " + " | ".join(HEADERS) + " |", "|" + "|".join("---" for _ in HEADERS) + "|"]
    lines += ["| " + " | ".join(_display(row)) + " |" for row in rows]
    sweeps = ", ".join(f"`{sweep}`" for sweep in result.get("sweep_ids", []))
    notes = (
        f"\n\nSweeps: {sweeps}. Accuracy counts the fault named; Strict also requires valid JSON; "
        "Proposal requires the right fault and no invented evidence; Grounded requires citing the real cause. "
        "p is an exact two-sided McNemar test against Baseline A on the same logs. Failed API calls are excluded."
    )
    return "\n".join(lines) + notes + "\n"


def to_csv(result: dict) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=COLUMNS)
    writer.writeheader()
    for row in table_rows(result):
        interval = row["accuracy_ci95"]
        writer.writerow({**row, "accuracy_ci95": "" if interval is None else f"{interval[0]}-{interval[1]}"})
    return buffer.getvalue()


def _latex_escape(text: str) -> str:
    for char, replacement in (("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("_", r"\_"), ("#", r"\#"), ("—", "--")):
        text = text.replace(char, replacement)
    return text


def to_latex(result: dict) -> str:
    rows = table_rows(result)
    spec = "lllr" + "r" * (len(HEADERS) - 4)
    lines = [
        r"\begin{tabular}{" + spec + "}",
        r"\hline",
        " & ".join(_latex_escape(header) for header in HEADERS) + r" \\",
        r"\hline",
    ]
    lines += [" & ".join(_latex_escape(cell) for cell in _display(row)) + r" \\" for row in rows]
    lines += [r"\hline", r"\end{tabular}"]
    return "\n".join(lines) + "\n"


FORMATS = {"markdown": to_markdown, "csv": to_csv, "latex": to_latex}

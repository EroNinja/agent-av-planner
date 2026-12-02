"""Offline checks for experiments and sweep comparison.

Run from backend/. No network.
"""

import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, ".")

from incident_response import db
from incident_response.comparison import compare_sweeps
from incident_response.conditions import diagnose
from incident_response.evaluation import Arm, select_logs
from incident_response.experiments import (
    FACTORS,
    MAX_VARIANTS,
    Variant,
    expand_grid,
    experiment_size,
    run_experiment_stream,
)
from incident_response.log_generator import discover_logs, generate_suite
from incident_response.providers.base import LLMResponse
from incident_response.taxonomy import FAULT_TYPES

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


# --- the grid ---------------------------------------------------------------

default = Variant()
check("default variant matches the prompt defaults", default.hint is True and default.latency_range is False)
check("default variant knows it is default", default.is_default and not Variant(hint=False).is_default)
check("key names every factor", default.key == "hint=1,latency_range=0", default.key)
check("label is readable", default.label == "spread hint · 45ms baseline", default.label)
check("round trip through a dict", Variant.from_dict(Variant(hint=False, latency_range=True).to_dict()) == Variant(False, True))
check("missing factors take defaults", Variant.from_dict({}) == default)

check("varying nothing gives the default", expand_grid([]) == [default])
one = expand_grid(["hint"])
check("one factor gives two variants", one == [Variant(hint=True), Variant(hint=False)], one)
both = expand_grid(["latency_range", "hint"])
check("two factors give four variants", len(both) == 4 and len(set(both)) == 4)
check("the default variant comes first", both[0].is_default)
check("factor order does not matter", both == expand_grid(["hint", "latency_range"]))
try:
    expand_grid(["temperature"])
    check("unknown factors are rejected", False)
except ValueError as exc:
    check("unknown factors are rejected", "temperature" in str(exc))
check("the full grid fits the cap", len(expand_grid(list(FACTORS))) <= MAX_VARIANTS)
check("size multiplies out", experiment_size(10, 2, 2, 4) == 160)


# --- comparison -------------------------------------------------------------


class Scripted:
    """Answers each log with a fixed label, by log name."""

    provider = "groq"
    model = "scripted"

    def __init__(self, answers):
        self.answers = answers

    def complete(self, system, user, max_tokens=4096):
        for name, label in self.answers.items():
            if name in user:
                break
        else:
            label = "no_fault"
        text = f'{{"predicted_fault": "{label}", "explanation": "x", "confidence": 0.7, "ranked_alternatives": []}}'
        return LLMResponse(text=text, provider="groq", model="scripted")


def record(conn, sweep, log_name, truth, predicted, condition="pipeline"):
    marker = f"request_id=0 status=ok latency_ms=40.00 message=\"{log_name}\""
    log = f"2026-03-14T09:15:00.000Z level=INFO {marker}\n"
    result = diagnose(log, Scripted({log_name: predicted}), condition)
    db.record_run(conn, result.to_dict(), log_name=log_name, true_fault=truth, noise=True, sweep_id=sweep, meta={})


with tempfile.TemporaryDirectory() as tmp:
    conn = db.connect(pathlib.Path(tmp) / "runs.db")
    db.init_db(conn)
    truths = {"a": "pool_exhausted", "b": "dependency_down", "c": "no_fault", "d": "no_fault", "e": "slow_query"}
    before = {"a": "pool_exhausted", "b": "pool_exhausted", "c": "slow_query", "d": "no_fault", "e": "slow_query"}
    after = {"a": "pool_exhausted", "b": "dependency_down", "c": "no_fault", "d": "no_fault", "e": "no_fault"}
    for name, truth in truths.items():
        record(conn, "A", name, truth, before[name])
        record(conn, "B", name, truth, after[name])
    record(conn, "A", "only_in_a", "no_fault", "no_fault")

    result = compare_sweeps(conn, "A", "B")
    group = result["groups"][0]
    check("runs pair on log name", result["n_shared"] == 5 and result["only_in_a"] == 1 and result["only_in_b"] == 0, result["n_shared"])
    check("one group per model and condition", len(result["groups"]) == 1 and group["condition"] == "pipeline")
    check("accuracy on each side", group["accuracy_a"]["k"] == 3 and group["accuracy_b"]["k"] == 4, (group["accuracy_a"], group["accuracy_b"]))
    check("delta is b minus a", group["delta"] == 0.2, group["delta"])
    check("discordant pairs are counted", group["only_a"] == 1 and group["only_b"] == 2, (group["only_a"], group["only_b"]))
    check("p is the exact McNemar", group["p"] == 1.0, group["p"])
    check("false alarms are on no_fault logs", group["false_alarms_a"]["k"] == 1 and group["false_alarms_b"]["k"] == 0 and group["false_alarms_a"]["n"] == 2)
    changed = {item["log_name"]: item for item in group["changed"]}
    check("changed answers are listed", set(changed) == {"b", "c", "e"}, sorted(changed))
    check("a change records both answers", changed["e"]["predicted_a"] == "slow_query" and changed["e"]["predicted_b"] == "no_fault")
    check("a change records both verdicts", changed["b"]["correct_a"] is False and changed["b"]["correct_b"] is True)
    reverse = compare_sweeps(conn, "B", "A")["groups"][0]
    check("swapping sides flips the delta", reverse["delta"] == -0.2 and reverse["only_a"] == group["only_b"])

    record(conn, "A", "a", "pool_exhausted", "pool_exhausted", condition="single_agent")
    record(conn, "B", "a", "pool_exhausted", "pool_exhausted", condition="single_agent")
    check("conditions are compared separately", len(compare_sweeps(conn, "A", "B")["groups"]) == 2)
    empty = compare_sweeps(conn, "A", "missing")
    check("a sweep with no runs pairs nothing", empty["n_shared"] == 0 and empty["groups"] == [] and empty["n_runs_b"] == 0)
    conn.close()


# --- running an experiment --------------------------------------------------

with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    generate_suite(tmp / "logs", FAULT_TYPES, runs_per_fault=2, noise=True)
    records = select_logs(discover_logs(tmp / "logs"), limit=4)
    conn = db.connect(tmp / "runs.db")
    db.init_db(conn)
    variants = expand_grid(["hint", "latency_range"])
    events = list(
        run_experiment_stream(records, [Arm("mock", "mock-heuristic")], conn, variants, ["single_agent", "pipeline"], name="grid", spec={"note": "test"})
    )
    kinds = [event["type"] for event in events]
    experiment_id = events[0]["experiment_id"]
    check("experiment starts and finishes", kinds[0] == "experiment_start" and kinds[-1] == "experiment_done")
    check("total counts every call", events[0]["total"] == 4 * 4 * 2, events[0]["total"])
    check("one sweep per variant", kinds.count("variant_start") == 4 and kinds.count("sweep_done") == 4)
    cells = [event for event in events if event["type"] == "cell"]
    check("every call is a cell", len(cells) == 32, len(cells))
    check("progress counts across variants", [cell["experiment_completed"] for cell in cells] == list(range(1, 33)))
    check("cells carry their variant", {cell["variant_key"] for cell in cells} == {variant.key for variant in variants})

    stored = db.get_experiment(conn, experiment_id)
    check("experiment is stored as done", stored["status"] == "done" and stored["finished_at"], stored["status"])
    check("name and spec are stored", stored["name"] == "grid" and stored["spec"] == {"note": "test"})
    check("sweeps keep the grid order", [sweep["variant_key"] for sweep in stored["sweeps"]] == [variant.key for variant in variants])
    check("each sweep has its runs", all(sweep["n_runs"] == 8 for sweep in stored["sweeps"]), [s["n_runs"] for s in stored["sweeps"]])
    check("experiments are listed", [item["id"] for item in db.list_experiments(conn)] == [experiment_id])
    check("an unknown experiment is None", db.get_experiment(conn, "missing") is None)

    prompts = {}
    sweep_ids = [sweep["sweep_id"] for sweep in stored["sweeps"]]
    for sweep_id, variant in zip(sweep_ids, variants):
        row = conn.execute("SELECT payload FROM runs WHERE sweep_id = ? LIMIT 1", (sweep_id,)).fetchone()
        prompts[variant.key] = row["payload"]
    check(
        "each sweep ran with its own prompt settings",
        all(f'"latency_range": {str(v.latency_range).lower()}' in prompts[v.key] and f'"prompt_hint": {str(v.hint).lower()}' in prompts[v.key] for v in variants),
    )

    stopped = run_experiment_stream(records, [Arm("mock", "mock-heuristic")], conn, variants[:2], ["pipeline"])
    stopped_id = next(stopped)["experiment_id"]
    next(stopped)
    next(stopped)
    stopped.close()
    check("an abandoned experiment is marked stopped", db.get_experiment(conn, stopped_id)["status"] == "stopped")
    conn.close()

    done = subprocess.run(
        [
            sys.executable, "run_experiment.py", "--arms", "mock:", "--vary", "hint", "--limit", "4",
            "--logs-dir", str(tmp / "logs"), "--db", str(tmp / "cli.db"), "--name", "cli",
        ],
        capture_output=True,
        text=True,
    )
    check("cli runs an experiment", done.returncode == 0 and "Compared with: spread hint" in done.stdout, done.stderr[-300:])
    check("cli prints the sweep ids", "Sweeps: " in done.stdout)
    bad = subprocess.run([sys.executable, "run_experiment.py", "--vary", "nope"], capture_output=True, text=True)
    check("cli rejects unknown factors", bad.returncode != 0 and "nope" in bad.stderr)

print("\nFAILED: " + ", ".join(fails) if fails else "\nALL EXPERIMENT CHECKS PASSED")
sys.exit(1 if fails else 0)

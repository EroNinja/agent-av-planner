"""Offline checks for the Log Explorer's timeline and claim annotations.

Run from backend/. No network.
"""

import pathlib
import sys
import tempfile

sys.path.insert(0, ".")

from incident_response import db
from incident_response.agents.log_correlator import correlate
from incident_response.conditions import diagnose
from incident_response.evidence import score_evidence
from incident_response.explorer import (
    ROLE_ERROR,
    ROLE_INJECTED,
    ROLE_OK,
    ROLE_RED_HERRING,
    annotate_claims,
    build_timeline,
    contiguous_blocks,
    explore,
    segment_explanation,
)
from incident_response.providers.mock_client import MockClient
from incident_response.taxonomy import FAULT_SCENARIOS
from incident_response.toy_service import run_service

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


# --- timeline ---------------------------------------------------------------

check("blocks group consecutive ids", contiguous_blocks([1, 2, 3, 7, 9, 10]) == [[1, 3], [7, 7], [9, 10]])
check("blocks ignore order and duplicates", contiguous_blocks([5, 4, 4, 6]) == [[4, 6]])
check("no ids gives no blocks", contiguous_blocks([]) == [])

run = run_service("pool_exhausted", 1, noise=True)
timeline = build_timeline(run.render(), run.meta())
requests = timeline["requests"]
roles = {r["request_id"]: r["role"] for r in requests}
check("every request is on the timeline", len(requests) == run.request_count, len(requests))
check("request ids are in order", [r["request_id"] for r in requests] == list(range(run.request_count)))
check("injected requests are marked", all(roles[i] == ROLE_INJECTED for i in run.injected_request_ids))
check("red herrings are marked", all(roles[i] == ROLE_RED_HERRING for i in run.red_herring_request_ids), run.red_herring_request_ids)
check("other requests are ok", all(role == ROLE_OK for i, role in roles.items() if i not in run.injected_request_ids + run.red_herring_request_ids))
check("injected ids form one burst", timeline["injected_blocks"] == [[run.injected_request_ids[0], run.injected_request_ids[-1]]])
check("timeline starts at zero", requests[0]["t_ms"] == 0.0)
check("time only moves forward", all(a["t_ms"] <= b["t_ms"] for a, b in zip(requests, requests[1:])))
check("duration is the last offset", timeline["duration_ms"] == requests[-1]["t_ms"])
check("warnings are kept apart", timeline["warnings"] and all(w["message"] for w in timeline["warnings"]), len(timeline["warnings"]))
check("warnings sit after a request", all(w["after_request"] is None or w["after_request"] in roles for w in timeline["warnings"]))
check("line numbers point at the log", all(run.render().splitlines()[r["line"] - 1].find(f"request_id={r['request_id']} ") != -1 for r in requests))
check("latency stats cover every request", timeline["latency"]["min"] <= timeline["latency"]["mean"] <= timeline["latency"]["max"])

bare = build_timeline(run.render())
check("without ground truth nothing is injected", not bare["injected_request_ids"] and ROLE_INJECTED not in {r["role"] for r in bare["requests"]})
check("without ground truth failures are errors", {r["role"] for r in bare["requests"] if r["status"] == "error"} == {ROLE_ERROR})
odd = build_timeline("not a log line\n\n" + run.render())
check("unparsed lines are counted", odd["unparsed_lines"] == 1 and len(odd["requests"]) == run.request_count)
check("an empty log has an empty timeline", build_timeline("")["requests"] == [] and build_timeline("")["duration_ms"] is None)

for fault in FAULT_SCENARIOS:
    sample = run_service(fault, 2, noise=True)
    sample_timeline = build_timeline(sample.render(), sample.meta())
    marked = [r["request_id"] for r in sample_timeline["requests"] if r["role"] == ROLE_INJECTED]
    check(f"{fault} marks exactly the injected ids", marked == sample.injected_request_ids)

# --- claims -----------------------------------------------------------------

log = run.render()
summary = correlate(log).to_dict()
burst = run.injected_request_ids
explanation = (
    f"The OperationalError failures form a burst over requests {burst[0]}-{burst[-1]}, "
    f"while request {run.request_count + 5} failed with a ConnectionRefusedError. "
    "Latency stayed near 48 ms, well under 100 ms, and request 0 succeeded."
)
claims = annotate_claims(explanation, log, summary)
by_text = {claim["text"]: claim for claim in claims}
check("error type in the log is supported", by_text["OperationalError"]["supported"])
check("error type not in the log is flagged", not by_text["ConnectionRefusedError"]["supported"])
check("a real burst citation is supported", by_text[f"requests {burst[0]}-{burst[-1]}"]["supported"])
check("an id past the run is flagged", not by_text[f"request {run.request_count + 5}"]["supported"])
check("a healthy request described as healthy is supported", by_text["request 0"]["supported"] and by_text["request 0"]["says_success"])
check("an observed latency is supported", by_text["48 ms"]["supported"])
check("a threshold is not a claim", "100 ms" not in by_text)
check("claims are in reading order", [c["start"] for c in claims] == sorted(c["start"] for c in claims))
check("positions match the text", all(explanation[c["start"] : c["end"]] == c["text"] for c in claims))
check("an empty explanation has no claims", annotate_claims("", log, summary) == [])
report = score_evidence(explanation, log, correlate(log))
flagged = {c["text"] for c in claims if not c["supported"]}
check(
    "wrong claims match the evidence score",
    len(flagged) == report.claims_checked - report.claims_supported == 2,
    (flagged, report.unsupported),
)

segments = segment_explanation(explanation, claims)
check("segments rebuild the explanation", "".join(s["text"] for s in segments) == explanation)
check("each kept claim is one segment", sum(1 for s in segments if "claim" in s) <= len(claims))
overlapping = [{"start": 0, "end": 10}, {"start": 5, "end": 12}]
check("overlapping claims keep the first", [s.get("claim") for s in segment_explanation("abcdefghijklmn", overlapping)] == [0, None])

# The explorer and the official score must agree on every claim they share.
for fault in FAULT_SCENARIOS + ["no_fault"]:
    for noise in (False, True):
        sample = run_service(fault, 3, noise=noise)
        text = sample.render()
        for condition in ("single_agent", "pipeline"):
            answer = diagnose(text, MockClient(), condition)
            report = score_evidence(answer.explanation, text, correlate(text))
            found = annotate_claims(answer.explanation, text, correlate(text).to_dict())
            unique = {}
            for claim in found:
                keys = (
                    [("type", claim["text"])]
                    if claim["kind"] == "error_type"
                    else [("id", i) for i in claim["ids"]]
                    if claim["kind"] == "request_ids"
                    else [("lat", claim["value"])]
                )
                for key in keys:
                    unique.setdefault(key, claim["supported"])
            unsupported = sum(1 for ok in unique.values() if not ok)
            check(
                f"{fault}/{'noisy' if noise else 'clean'}/{condition} agrees with the evidence score",
                unsupported == report.claims_checked - report.claims_supported,
                (unsupported, report.claims_checked, report.claims_supported),
            )

# --- the whole view ---------------------------------------------------------

with tempfile.TemporaryDirectory() as tmp:
    conn = db.connect(pathlib.Path(tmp) / "runs.db")
    db.init_db(conn)
    for condition in ("single_agent", "pipeline"):
        result = diagnose(log, MockClient(), condition)
        db.record_run(conn, result.to_dict(), log_name="pool_exhausted_run1_noisy", true_fault="pool_exhausted", noise=True, sweep_id="s1", meta=run.meta())
    db.record_run(conn, diagnose(log, MockClient(), "pipeline").to_dict(), log_name="other_log", true_fault="no_fault", noise=True, sweep_id="s1", meta={})

    stored = db.runs_for_log(conn, "pool_exhausted_run1_noisy")
    check("runs are found by log name", len(stored) == 2 and all(r["true_fault"] == "pool_exhausted" for r in stored))
    check("newest run comes first", stored[0]["id"] > stored[1]["id"])
    check("payload is decoded", isinstance(stored[0]["payload"], dict) and "explanation" in stored[0]["payload"])
    check("failure labels are decoded", isinstance(stored[0]["failure_labels"], list))
    check("limit is applied", len(db.runs_for_log(conn, "pool_exhausted_run1_noisy", limit=1)) == 1)
    check("an unknown log has no runs", db.runs_for_log(conn, "missing") == [])

    view = explore(log, run.meta(), stored)
    check("view has the timeline", len(view["timeline"]["requests"]) == run.request_count)
    check("view has the parser summary", view["summary"]["error_count"] == len(burst) + len(run.red_herring_request_ids))
    check("view has every answer", len(view["answers"]) == 2)
    answer = view["answers"][0]
    check("answer keeps its verdict", answer["correct"] is True and answer["predicted_fault"] == "pool_exhausted")
    check("answer segments rebuild its explanation", "".join(s["text"] for s in answer["segments"]) == answer["explanation"])
    check("cited ids split into injected and not", set(answer["cited_injected"]) | set(answer["cited_not_injected"]) == set(answer["cited_failure_ids"]))
    check("stats count correct answers", view["answer_stats"]["correct"] == 2 and view["answer_stats"]["scored"] == 2)
    check("stats tally predictions", view["answer_stats"]["predictions"] == {"pool_exhausted": 2})
    empty = explore(log, run.meta(), [])
    check("a log with no answers still has a timeline", empty["answers"] == [] and empty["timeline"]["requests"])
    conn.close()

print("\nFAILED: " + ", ".join(fails) if fails else "\nALL EXPLORER CHECKS PASSED")
sys.exit(1 if fails else 0)

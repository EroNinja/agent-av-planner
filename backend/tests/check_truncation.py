"""Offline checks for answers cut off by the output token limit.

Run from backend/. No network.
"""

import pathlib
import sys
import tempfile

sys.path.insert(0, ".")

from incident_response import db
from incident_response.analysis import analyze
from incident_response.conditions import diagnose
from incident_response.providers.base import LLMResponse
from incident_response.toy_service import run_service

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


class FakeClient:
    provider = "groq"

    def __init__(self, text, meta):
        self.model = "fake"
        self.text, self.meta = text, meta

    def complete(self, system, user, max_tokens=4096):
        return LLMResponse(text=self.text, provider="groq", model="fake", output_tokens=max_tokens, raw_meta=self.meta)


GOOD = '{"predicted_fault": "pool_exhausted", "explanation": "burst", "confidence": 0.8, "ranked_alternatives": []}'

check("groq length stop is truncated", LLMResponse("", "groq", "m", raw_meta={"finish_reason": "length"}).truncated)
check("anthropic max_tokens stop is truncated", LLMResponse("", "anthropic", "m", raw_meta={"stop_reason": "max_tokens"}).truncated)
check("normal stop is not truncated", not LLMResponse("", "groq", "m", raw_meta={"finish_reason": "stop"}).truncated)
check("missing metadata is not truncated", not LLMResponse("", "mock", "m").truncated)

log = run_service("pool_exhausted", 1, noise=True).render()
empty = diagnose(log, FakeClient("", {"finish_reason": "length"}), "pipeline")
check("an empty cut-off answer is malformed", empty.malformed and empty.predicted_fault is None)
check("an empty cut-off answer is truncated", empty.truncated)
check("a truncated answer is not an API failure", not empty.api_error)

finished = diagnose(log, FakeClient(GOOD, {"finish_reason": "stop"}), "single_agent")
check("a finished answer is not truncated", not finished.truncated and not finished.malformed)

with tempfile.TemporaryDirectory() as tmp:
    conn = db.connect(pathlib.Path(tmp) / "runs.db")
    db.init_db(conn)
    meta = {"fault_type": "pool_exhausted", "request_count": 30}
    for condition, result in (("single_agent", finished), ("pipeline", empty)):
        db.record_run(conn, result.to_dict(), log_name="pool_exhausted_run1_noisy", true_fault="pool_exhausted", noise=True, sweep_id="t1", meta=meta)
    arm = analyze(conn, ["t1"])["arms"][0]
    check("analysis counts the truncated pipeline answer", arm["pipeline"]["truncated"] == 1, arm["pipeline"]["truncated"])
    check("analysis counts none for the baseline", arm["single_agent"]["truncated"] == 0)
    check("truncated answers are still counted as malformed", arm["pipeline"]["malformed"] == 1)
    conn.close()

print("\nFAILED: " + ", ".join(fails) if fails else "\nALL TRUNCATION CHECKS PASSED")
sys.exit(1 if fails else 0)

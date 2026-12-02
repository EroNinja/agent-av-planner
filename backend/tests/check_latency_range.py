"""Offline checks for the latency-range prompt option.

Run from backend/. No network.
"""

import sys

sys.path.insert(0, ".")

from incident_response.agents.hypothesis_agent import POINT_BASELINE_RULE, RANGE_BASELINE_RULE, system_prompt
from incident_response.conditions import diagnose
from incident_response.providers.base import LLMResponse
from incident_response.toy_service import run_service

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


class Recorder:
    """Captures every system prompt it is sent."""

    provider = "groq"
    model = "recorder"

    def __init__(self):
        self.prompts = []

    def complete(self, system, user, max_tokens=4096):
        self.prompts.append(system)
        return LLMResponse(
            text='{"predicted_fault": "no_fault", "explanation": "none", "confidence": 0.9, "ranked_alternatives": []}',
            provider="groq",
            model="recorder",
        )


default = system_prompt()
ranged = system_prompt(latency_range=True)
check("default keeps the single 45ms baseline", POINT_BASELINE_RULE in default)
check("default has no range rule", RANGE_BASELINE_RULE not in default)
check("range replaces the 45ms figure", "45ms" not in ranged and RANGE_BASELINE_RULE in ranged)
check("range keeps the rest of the prompt", default.replace(POINT_BASELINE_RULE, RANGE_BASELINE_RULE) == ranged)
check("range combines with no-hint", "SPREAD ACROSS" not in system_prompt(hint=False, latency_range=True))
check("range combines with recovery", "recovery" in system_prompt(recovery=True, latency_range=True))
check("no stray placeholder", "{latency_rule}" not in ranged and "{latency_rule}" not in default)

log = run_service("no_fault", 1, noise=True).render()
for condition in ("single_agent", "pipeline", "pipeline_no_spacing"):
    client = Recorder()
    result = diagnose(log, client, condition, latency_range=True)
    check(f"{condition} sends the range prompt", client.prompts and RANGE_BASELINE_RULE in client.prompts[-1])
    check(f"{condition} records the option", result.latency_range is True)

client = Recorder()
result = diagnose(log, client, "pipeline")
check("the option is off by default", result.latency_range is False and POINT_BASELINE_RULE in client.prompts[-1])

print("\nFAILED: " + ", ".join(fails) if fails else "\nALL LATENCY RANGE CHECKS PASSED")
sys.exit(1 if fails else 0)

"""Data for the Log Explorer: one log, laid out request by request.

The evaluation reduces every run to a handful of numbers. The explorer goes the
other way: it shows a single log as a timeline, marks which requests the fault
actually broke and which errors were red herrings, and lines every stored model
answer up against it, claim by claim. Nothing here feeds back into scoring.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime

from .agents.log_correlator import LINE_RE, correlate
from .evidence import (
    ERROR_TYPE_RE,
    ID_MENTION_RE,
    LATENCY_RE,
    LATENCY_TOLERANCE,
    LOG_LATENCY_RE,
    NEUTRAL_AFTER_RE,
    NEUTRAL_BEFORE_RE,
    SUCCESS_AFTER_RE,
    SUCCESS_BEFORE_RE,
    THRESHOLD_BEFORE_RE,
    _expand_ids,
    _says_failure,
)

# Shown as the healthy band on the timeline. Matches the range rule in the
# latency-range prompt, so the chart and the prompt describe the same thing.
HEALTHY_LATENCY_MS = (20.0, 100.0)

ROLE_INJECTED = "injected"
ROLE_RED_HERRING = "red_herring"
ROLE_ERROR = "error"
ROLE_OK = "ok"


def _parse_ts(raw: str) -> datetime | None:
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None


def _role(request_id: int, failed: bool, injected: set[int], red_herrings: set[int]) -> str:
    if request_id in injected:
        return ROLE_INJECTED
    if request_id in red_herrings:
        return ROLE_RED_HERRING
    return ROLE_ERROR if failed else ROLE_OK


def contiguous_blocks(ids: list[int]) -> list[list[int]]:
    """Group sorted ids into runs of consecutive values: [1, 2, 3, 7] -> [[1, 3], [7, 7]]."""
    blocks: list[list[int]] = []
    for request_id in sorted(set(ids)):
        if blocks and request_id == blocks[-1][1] + 1:
            blocks[-1][1] = request_id
        else:
            blocks.append([request_id, request_id])
    return blocks


def build_timeline(log_text: str, meta: dict | None = None) -> dict:
    """Every request and warning in the log, with its role in the ground truth.

    `meta` is the hidden ground truth. Without it (an uploaded log, say) every
    failure is just an error and nothing is marked as injected.
    """
    meta = meta or {}
    injected = {int(i) for i in meta.get("injected_request_ids") or []}
    red_herrings = {int(i) for i in meta.get("red_herring_request_ids") or []}

    requests: list[dict] = []
    warnings: list[dict] = []
    start: datetime | None = None
    unparsed = 0

    for line_no, raw_line in enumerate(log_text.splitlines(), start=1):
        line = raw_line.strip()
        if not line:
            continue
        match = LINE_RE.match(line)
        if not match:
            unparsed += 1
            continue
        groups = match.groupdict()
        stamp = _parse_ts(groups["ts"])
        if stamp is not None and start is None:
            start = stamp
        offset = round((stamp - start).total_seconds() * 1000, 1) if stamp is not None and start is not None else None

        if groups["level"] == "WARN" or groups["request_id"] is None:
            warnings.append(
                {
                    "line": line_no,
                    "t_ms": offset,
                    "component": groups["component"],
                    "message": groups["message"],
                    "after_request": requests[-1]["request_id"] if requests else None,
                }
            )
            continue

        request_id = int(groups["request_id"])
        failed = groups["status"] == "error"
        requests.append(
            {
                "request_id": request_id,
                "line": line_no,
                "t_ms": offset,
                "latency_ms": float(groups["latency"]) if groups["latency"] is not None else None,
                "status": groups["status"] or "unknown",
                "error_type": groups["error_type"],
                "message": groups["message"],
                "role": _role(request_id, failed, injected, red_herrings),
            }
        )

    latencies = [r["latency_ms"] for r in requests if r["latency_ms"] is not None]
    failing = [r["request_id"] for r in requests if r["status"] == "error"]
    return {
        "requests": requests,
        "warnings": warnings,
        "unparsed_lines": unparsed,
        "fault_type": meta.get("fault_type"),
        "injected_request_ids": sorted(injected),
        "red_herring_request_ids": sorted(red_herrings),
        "failing_request_ids": failing,
        "failure_blocks": contiguous_blocks(failing),
        "injected_blocks": contiguous_blocks(sorted(injected)),
        "latency": {
            "mean": round(sum(latencies) / len(latencies), 1) if latencies else None,
            "min": round(min(latencies), 1) if latencies else None,
            "max": round(max(latencies), 1) if latencies else None,
            "healthy_band": list(HEALTHY_LATENCY_MS),
        },
        "duration_ms": requests[-1]["t_ms"] if requests and requests[-1]["t_ms"] is not None else None,
    }


# --------------------------------------------------------------------------
# Claims in an explanation, located in its text
# --------------------------------------------------------------------------


def annotate_claims(explanation: str, log_text: str, summary: dict) -> list[dict]:
    """Every checkable claim in an explanation, with where it is and whether it holds.

    Uses the same rules as `evidence.score_evidence`, but keeps the position
    of each claim so the dashboard can underline it in place. The score stays
    the source of truth: a test holds the two to the same verdicts.
    """
    if not explanation:
        return []
    claims: list[dict] = []
    error_ids = set(summary.get("error_request_ids") or [])
    total_requests = int(summary.get("total_requests") or 0)
    latency_mean = float(summary.get("latency_ms_mean") or 0.0)

    for match in ERROR_TYPE_RE.finditer(explanation):
        found = match.group(1) in log_text
        claims.append(
            {
                "kind": "error_type",
                "start": match.start(1),
                "end": match.end(1),
                "text": match.group(1),
                "supported": found,
                "note": "appears in the log" if found else "does not appear in the log",
            }
        )

    if total_requests:
        for match in ID_MENTION_RE.finditer(explanation):
            before, after = explanation[: match.start()], explanation[match.end() :]
            if NEUTRAL_BEFORE_RE.search(before) or NEUTRAL_AFTER_RE.search(after):
                continue
            says_success = bool(SUCCESS_BEFORE_RE.search(before) or SUCCESS_AFTER_RE.search(after))
            if not says_success and not _says_failure(before, after):
                continue
            ids = _expand_ids(match.group(1))
            if not ids:
                continue
            problems = []
            for request_id in ids:
                if request_id >= total_requests:
                    problems.append(f"{request_id} is outside the run")
                elif says_success and request_id in error_ids:
                    problems.append(f"{request_id} failed")
                elif not says_success and request_id not in error_ids:
                    problems.append(f"{request_id} did not fail")
            claims.append(
                {
                    "kind": "request_ids",
                    "start": match.start(),
                    "end": match.end(),
                    "text": match.group(0),
                    "ids": ids,
                    "says_success": says_success,
                    "supported": not problems,
                    "note": "; ".join(problems)
                    or ("described as healthy, and they were" if says_success else "these requests failed"),
                }
            )

    observed = [float(value) for value in LOG_LATENCY_RE.findall(log_text)]
    if observed:
        floor = min(observed) * (1 - LATENCY_TOLERANCE)
        ceiling = max(observed) * (1 + LATENCY_TOLERANCE)
        for match in LATENCY_RE.finditer(explanation):
            raw = match.group(1)
            if THRESHOLD_BEFORE_RE.search(explanation[: match.start()]):
                continue
            value = float(raw)
            if abs(value - 45.0) < 5.0 and abs(latency_mean - 45.0) > 50.0:
                continue
            supported = floor <= value <= ceiling or f"{raw}ms" in log_text
            claims.append(
                {
                    "kind": "latency",
                    "start": match.start(),
                    "end": match.end(),
                    "text": match.group(0),
                    "value": value,
                    "supported": supported,
                    "note": (
                        f"within the observed {min(observed)}-{max(observed)}ms"
                        if supported
                        else f"outside the observed {min(observed)}-{max(observed)}ms"
                    ),
                }
            )

    claims.sort(key=lambda claim: (claim["start"], claim["end"]))
    return claims


def segment_explanation(explanation: str, claims: list[dict]) -> list[dict]:
    """Split an explanation into plain and claim segments, dropping overlaps.

    The dashboard renders the segments in order; overlapping claims (an error
    type inside a request-id phrase, say) keep the one that starts first.
    """
    segments: list[dict] = []
    cursor = 0
    for index, claim in enumerate(claims):
        if claim["start"] < cursor:
            continue
        if claim["start"] > cursor:
            segments.append({"text": explanation[cursor : claim["start"]]})
        segments.append({"text": explanation[claim["start"] : claim["end"]], "claim": index})
        cursor = claim["end"]
    if cursor < len(explanation):
        segments.append({"text": explanation[cursor:]})
    return segments


# --------------------------------------------------------------------------
# One log, everything about it
# --------------------------------------------------------------------------


def _answer(run: dict, log_text: str, summary: dict, injected: set[int]) -> dict:
    """A stored diagnosis, reduced to what the explorer shows."""
    payload = run.get("payload") or {}
    explanation = run.get("explanation") or payload.get("explanation") or ""
    claims = annotate_claims(explanation, log_text, summary)
    cited = sorted({i for claim in claims if claim["kind"] == "request_ids" and not claim["says_success"] for i in claim["ids"]})
    return {
        "id": run["id"],
        "created_at": run.get("created_at"),
        "sweep_id": run.get("sweep_id"),
        "condition": run["condition"],
        "provider": run["provider"],
        "model": run["model"],
        "predicted_fault": run.get("predicted_fault"),
        "correct": None if run.get("api_error") else bool(run.get("correct")),
        "confidence": run.get("confidence"),
        "malformed": bool(run.get("malformed")),
        "api_error": bool(run.get("api_error")),
        "truncated": bool(payload.get("truncated")),
        "evidence_score": run.get("evidence_score"),
        "failure_labels": run.get("failure_labels") or [],
        "explanation": explanation,
        "claims": claims,
        "segments": segment_explanation(explanation, claims),
        "cited_failure_ids": cited,
        "cited_injected": sorted(set(cited) & injected),
        "cited_not_injected": sorted(set(cited) - injected),
        "tokens": {"input": run.get("input_tokens") or 0, "output": run.get("output_tokens") or 0},
        "latency_ms": run.get("llm_latency_ms"),
    }


def explore(log_text: str, meta: dict | None, runs: list[dict]) -> dict:
    """The explorer's whole view of one log: timeline, parser summary and answers."""
    summary = correlate(log_text).to_dict()
    timeline = build_timeline(log_text, meta)
    injected = set(timeline["injected_request_ids"])
    answers = [_answer(run, log_text, summary, injected) for run in runs]
    scored = [answer for answer in answers if answer["correct"] is not None]
    return {
        "timeline": timeline,
        "summary": summary,
        "answers": answers,
        "answer_stats": {
            "total": len(answers),
            "correct": sum(1 for answer in scored if answer["correct"]),
            "scored": len(scored),
            "with_unsupported_claims": sum(
                1 for answer in answers if any(not claim["supported"] for claim in answer["claims"])
            ),
            "predictions": dict(Counter(answer["predicted_fault"] or "unparsed" for answer in scored).most_common()),
        },
    }


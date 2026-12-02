"""Offline checks for choosing which logs a sweep runs on.

Run from backend/. No network.
"""

import collections
import pathlib
import sys
import tempfile

sys.path.insert(0, ".")

from incident_response.evaluation import select_logs
from incident_response.log_generator import discover_logs, generate_suite
from incident_response.taxonomy import FAULT_TYPES

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


with tempfile.TemporaryDirectory() as tmp:
    logs_dir = pathlib.Path(tmp)
    generate_suite(logs_dir, FAULT_TYPES, runs_per_fault=3, noise=False)
    generate_suite(logs_dir, FAULT_TYPES, runs_per_fault=3, noise=True)
    records = discover_logs(logs_dir)
    check("suite has 24 logs", len(records) == 24, len(records))

    everything = select_logs(records)
    check("no filters keeps every log", len(everything) == len(records))

    eight = select_logs(records, limit=8)
    counts = collections.Counter(record.true_fault for record in eight)
    check("limit 8 covers every fault type", set(counts) == set(FAULT_TYPES), dict(counts))
    check("limit 8 has two of each fault", set(counts.values()) == {2}, dict(counts))

    four = select_logs(records, limit=4)
    check("limit 4 has one of each fault", sorted(r.true_fault for r in four) == sorted(FAULT_TYPES))

    noisy = select_logs(records, noise=True)
    check("noisy filter keeps only noisy logs", noisy and all(r.noise for r in noisy), len(noisy))
    clean = select_logs(records, noise=False)
    check("clean filter keeps only clean logs", clean and not any(r.noise for r in clean), len(clean))
    check("clean and noisy split the set", len(noisy) + len(clean) == len(records))

    pool = select_logs(records, faults=["pool_exhausted"])
    check("fault filter keeps one fault", pool and {r.true_fault for r in pool} == {"pool_exhausted"}, len(pool))

    mixed = select_logs(records, limit=3, faults=["slow_query", "no_fault"], noise=True)
    check("filters combine before the cap", len(mixed) == 3 and all(r.noise for r in mixed), [r.name for r in mixed])
    check("combined cap stays balanced", {r.true_fault for r in mixed} == {"slow_query", "no_fault"})

    check("no match returns nothing", select_logs(records, faults=["dependency_down+slow_query"]) == [])

print()
print("FAILED: " + ", ".join(fails) if fails else "ALL LOG SELECTION CHECKS PASSED")
sys.exit(1 if fails else 0)

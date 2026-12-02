"""Offline checks for the confusion matrix and per-class F1.

Run from backend/. No network.
"""

import sys

sys.path.insert(0, ".")

from incident_response.analysis import UNPARSED, confusion_matrix

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))
    if not ok:
        fails.append(name)


def rows(*pairs):
    return [{"true_fault": truth, "predicted_fault": predicted} for truth, predicted in pairs]


perfect = confusion_matrix(rows(("dependency_down", "dependency_down"), ("no_fault", "no_fault")))
check("perfect run has macro F1 of 1", perfect["macro_f1"] == 1.0, perfect["macro_f1"])
check("rows and columns match the faults seen", perfect["rows"] == perfect["columns"] == ["dependency_down", "no_fault"])

mixed = confusion_matrix(
    rows(
        ("dependency_down", "dependency_down"),
        ("dependency_down", "pool_exhausted"),
        ("pool_exhausted", "pool_exhausted"),
        ("pool_exhausted", "pool_exhausted"),
        ("no_fault", "dependency_down"),
        ("no_fault", None),
    )
)
counts = mixed["counts"]
check("a confusion lands off the diagonal", counts["dependency_down"]["pool_exhausted"] == 1)
check("a false alarm lands in the no_fault row", counts["no_fault"]["dependency_down"] == 1)
check("a missing label is counted as unparsed", mixed["columns"][-1] == UNPARSED and counts["no_fault"][UNPARSED] == 1)
check("every run is counted once", sum(sum(row.values()) for row in counts.values()) == 6)

dep = mixed["per_class"]["dependency_down"]
check("precision counts every call of the label", dep["precision"] == 0.5, dep)
check("recall is over the true support", dep["recall"] == 0.5 and dep["support"] == 2, dep)
pool = mixed["per_class"]["pool_exhausted"]
check("precision with a wrong call", pool["precision"] == round(2 / 3, 4) and pool["recall"] == 1.0, pool)
check("F1 is the harmonic mean", pool["f1"] == 0.8, pool)
none = mixed["per_class"]["no_fault"]
check("a class never called has no precision but F1 of 0", none["precision"] is None and none["recall"] == 0.0 and none["f1"] == 0.0, none)
check("macro F1 counts a class the model never names", mixed["macro_f1"] == round((0.5 + 0.8 + 0.0) / 3, 4), mixed["macro_f1"])

wrong_only = confusion_matrix(rows(("slow_query", "no_fault"), ("no_fault", "slow_query")))
check("all-wrong classes score F1 of 0", wrong_only["per_class"]["slow_query"]["f1"] == 0.0, wrong_only["per_class"])

compound = confusion_matrix(rows(("dependency_down+slow_query", "dependency_down")))
check("labels outside the true set get their own column", "dependency_down" in compound["columns"] and compound["counts"]["dependency_down+slow_query"]["dependency_down"] == 1)

empty = confusion_matrix([])
check("no rows gives an empty matrix", empty["rows"] == [] and empty["macro_f1"] is None)

print("\nFAILED: " + ", ".join(fails) if fails else "\nALL CONFUSION CHECKS PASSED")
sys.exit(1 if fails else 0)

# Repeatability Check


## Objective

Seeing if identical runs give identical answers. The differences of 1-3 logs only matter if reruns with nothing changed would not differ by that much.

## Setup

- Model: `groq:openai/gpt-oss-20b`, temperature 0, unchanged code and prompts.
- Logs: 8 noisy D1 logs, 2 per fault type (`--limit 8`, balanced).
- Conditions: `single_agent`, `pipeline` and `pipeline_no_spacing`, each with the prompt hint on and off, giving 48 answers per run.
- The same experiment was run twice and the answers were paired by log, condition and hint setting.

```bash
python run_experiment.py --arms groq:openai/gpt-oss-20b --vary hint \
  --conditions single_agent,pipeline,pipeline_no_spacing --noise noisy --limit 8 --name <name>
```

| Run | Experiment | Hint on | Hint off |
|---|---|---|---|
| Original | `657b05c30063` | `a0bbea1fb7ba` | `eabcd2e52d20` |
| Rerun | `394f2909438e` | `d96f0b12a264` | `87a758527156` |

## Result

**5 of 48 answers changed between identical runs (10.4%, 95% Wilson CI 4.5–22%).** All five changed from right to wrong or from wrong to right.

| Hint | Condition | Log | Original | Rerun |
|---|---|---|---|---|
| On | single_agent | `no_fault_run1_noisy` | no_fault (right) | dependency_down (wrong) |
| On | pipeline_no_spacing | `pool_exhausted_run1_noisy` | pool_exhausted (right) | dependency_down (wrong) |
| Off | pipeline | `no_fault_run1_noisy` | no_fault (right) | dependency_down (wrong) |
| Off | pipeline | `no_fault_run2_noisy` | no_fault (right) | no answer (wrong) (used all 2,048 output tokens) |
| Off | pipeline_no_spacing | `no_fault_run1_noisy` | dependency_down (wrong) | no_fault (right) |

## Takeaways

- With this model on Groq, temperature 0 does not make answers repeatable.
- Three of the five changes are on `no_fault_run1_noisy`, a healthy log containing two red-herring `TimeoutError`s. On logs like this the model's decision is unstable whatever the condition.
- The first run's only miss suggested that spacing fields help. In the rerun the miss moved to the full pipeline, so that signal was run-to-run noise.
- Single-run differences of a few logs between conditions should not be treated as real effects. Larger comparisons should be run at least twice and report agreement between runs.

## Limitations

One model, 8 logs and two runs. Other models may be more stable.

## Data

Exported locally to `backend/outputs/` (gitignored): `repeatability_answers.csv` (all 96 answers, paired) and one summary table per sweep (`repeatability_<run>_<hint>_<sweep>.csv`)

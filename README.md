# Multi-Agent Incident Response via Controlled Fault Injection

A full-stack implementation of the CSE 598 capstone proposal: a toy service with
deterministic fault injection, two diagnosis architectures compared head to head,
and a web dashboard to drive and inspect both.

The research question is whether a **multi-agent pipeline** (deterministic log
parsing → one LLM call → deterministic runbook lookup) diagnoses faults better
than a **single-agent baseline** (one LLM call on raw log text). Both conditions
make exactly one model call, so any difference is attributable to architecture
rather than to API budget.

---

## What this adds to the Phase 0 proposal

Phase 0 reported 100% accuracy for *both* conditions across 16 logs — a ceiling
effect that leaves the research question unanswerable. Four changes open it back up:

| Addition | Why |
|---|---|
| **Multi-provider** — Claude *and* Groq-hosted open models behind one interface | The capability axis. Opus solves this task from raw text either way; weaker models are where structured input should start to matter. Groq's free tier makes the sweep cost nothing. |
| **Noise mode** — one shared error name for database faults, unrelated warnings, red-herring transients, irregular cadence | Removes the error name that would identify the fault by itself, leaving the distribution of failures to reason about. Addresses §7 of the proposal. |
| **Evidence-citation scoring** | Checks that request ids, error types and latency figures cited in the explanation actually exist in the log. A correct label citing invented evidence is right by luck, and accuracy alone can't see that. |
| **Web tier** — FastAPI + React dashboard | Live agent trace, sweep runner, comparison charts, run history. |

The proposal's documented CLI commands work as written. This is a rebuild from the PDF, not a fork of the original repository, so its logs and outputs are not byte-identical to Phase 0.

---

## Quick start

No API key is needed to run everything — the `mock` provider is a deterministic
offline rule engine.

```bash
cd backend && pip install -r requirements.txt
```

```bash
cd frontend && npm install
```

Copy `backend/.env.example` to `backend/.env` and fill in whichever keys you have.

Then start both servers (two terminals):

```bash
python -m uvicorn --app-dir backend incident_response.api:app --port 8000
```

```bash
npm --prefix frontend run dev
```

Open http://localhost:5173. The **API keys** button in the header saves, tests,
switches and removes keys for each provider. The active key lives in `backend/.env`,
so the CLI uses the same one, and other saved keys live in `backend/data/keys.json`.
Both are plain text and gitignored, and the backend only answers on local hostnames.

---

## Command line

The proposal's documented invocations work as written:

```bash
python generate_logs.py --fault-type pool_exhausted --run-id 1
```

```bash
python diagnose.py --log logs/pool_exhausted_run1.log
```

```bash
python run_pipeline.py --log logs/pool_exhausted_run1.log
```

```bash
python evaluate.py --logs-dir logs/ --output outputs/comparison_results.csv
```

Plus the new flags:

```bash
python generate_logs.py --suite --runs-per-fault 10 --noise
```

```bash
python evaluate.py --arms anthropic:claude-opus-5-5,groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b
```

`--provider mock` on any command runs it offline.

---

## Architecture

```
backend/
  incident_response/
    toy_service.py          deterministic fault injection, request-id keyed
    log_generator.py        writes <scenario>.log + hidden <scenario>.meta.json
    taxonomy.py             fault types, descriptions, runbook table
    evidence.py             automatic evidence-citation scoring
    explorer.py             per-request timeline and located claims for the Explorer tab
    experiments.py          prompt-variant grids, run as one sweep per variant
    comparison.py           two sweeps paired log by log
    report.py               report tables as Markdown, CSV or LaTeX
    conditions.py           the two experimental arms, as event streams
    evaluation.py           sweep engine (log × model × condition)
    db.py                   SQLite persistence + aggregation
    api.py                  FastAPI, SSE endpoints
    agents/
      log_correlator.py     step 1 — deterministic regex parse
      hypothesis_agent.py   step 2 — THE single LLM call
      runbook_agent.py      step 3 — deterministic lookup
    providers/
      base.py               LLMClient protocol, tolerant JSON extraction
      anthropic_client.py   official anthropic SDK
      groq_client.py        openai SDK pointed at Groq
      mock_client.py        offline rule engine
  diagnose.py  run_pipeline.py  generate_logs.py  evaluate.py  run_experiment.py  export_report.py

frontend/
  src/components/  DiagnoseView · AgentTrace · VerdictCard · CompareView · RunsView · ExplorerView · ExperimentsView
  src/components/experiments/  ExperimentBuilder · ExperimentList · ExperimentResults · ComparisonTable · SweepCompare
  src/components/explorer/  LogPicker · RequestTimeline · RequestDetail · RawLogPanel · SummaryPanel · AnswersPanel · AnswerCard
```

The CLI and the API both import the same core package, so the web tier cannot
drift from the graded command-line artifacts.

### Conditions

```
single_agent : raw log text ───────────────────────► [Hypothesis Agent · LLM] ──► verdict

pipeline     : raw log text ──► [Log Correlator]  ──► [Hypothesis Agent · LLM] ──► [Runbook] ──► verdict
                                 deterministic                 ONE call           deterministic
```

The Log Correlator and Runbook Agent are plain Python because parsing, counting
and table lookup are arithmetic, not reasoning. Spending LLM calls on them would
break the call-count parity that makes this a test of architecture.

---

## Methodology notes

Decisions that matter if you are reading the numbers:

**Effort is pinned, not just call count.** On current Claude models thinking is
always on and bills as output. Leaving effort at its default would let the
raw-log arm spend more reasoning than the structured-summary arm, so the two
would be matched on call count but not on compute. Both arms run at
`output_config: {effort: "low"}`.

**JSON is extracted by prompt, not by provider machinery.** Anthropic's
`output_config.format` and OpenAI's `response_format` differ in strength. Using
each provider's best enforcement would make the malformed-output rate a
measurement of the enforcement layer rather than of the model, so every provider
gets plain prompting and the same tolerant parser. Malformed answers are
recorded as a metric, never retried away. (Rate-limit failures *are* retried
with backoff — that is transport, not model behaviour.)

**Both conditions get the same facts.** The healthy-latency baseline lives in the
shared system prompt. The summary payload adds only notes describing its own
fields.

**Accuracy is reported two ways.** `accuracy` scores the fault the model named,
even if the rest of its JSON was broken. `strict` also requires valid JSON. If the
pipeline wins only on `strict`, its advantage is formatting rather than diagnosis.
API failures are excluded from both and counted as `failed`.

**The mock provider is a rules-only baseline, not a model.** It pattern-matches
strings, was written with knowledge of the log generator, and also lets the dashboard
and harness be developed offline. The API rejects
sweeps that mix it with real models and leaves it out of the pooled view.

---

## Analysis

```bash
python analyze.py
```

Reports, per model and log length: accuracy, whether each run meets the proposal's
success criterion (right fault and no invented evidence), whether it is grounded
(cites the real cause), exact McNemar p-values on the paired logs, Brier and
calibration error, and token use. The dashboard's Compare tab shows the same table.

To test log length, generate a set for each length with `--requests 75 --logs-dir
logs/r75`, run one sweep per set, then pass all the ids to `analyze.py --sweeps`.
Non-default lengths get a `_r75` suffix so they can coexist.

`--confusion` adds a confusion matrix per condition (rows are the true fault, columns
the predicted one) with recall per fault and a macro F1. A fault the model never names
scores F1 = 0, so a model that never says `no_fault` is not flattered. The Compare tab
shows the same matrices. Answers that hit the output token limit are counted separately
from other malformed answers, since a model that spends its whole budget reasoning has a
budget problem rather than a formatting one.

### Tables for the report

```bash
python export_report.py --sweeps id1,id2 --format markdown
```

Writes one row per model, log length and method: accuracy with a 95% Wilson interval,
strict, proposal criterion, grounded, macro F1, malformed and truncated answers, mean
tokens, and the paired McNemar p against Baseline A. `--format csv` or `--format latex`
change the output, and `--output FILE` writes it to a file. The numbers come from the
same analysis as `analyze.py`, so the report cannot disagree with the dashboard.
In the dashboard, the **Copy table**, **CSV** and **LaTeX** buttons on the Paired analysis
card do the same through `GET /api/report?sweep_ids=...&format=...`.

---

## Log Explorer

The **Explorer** tab shows one log request by request, which is the quickest way to see
why a model got a log right or wrong:

- **Timeline.** Latency per request, coloured by what the request was in the ground
  truth: the injected fault, a red herring, another error or ok. It is drawn over the
  healthy 20-100ms band and the injected window. A strip below shows only the failures,
  so a `pool_exhausted` burst reads as one solid block and `dependency_down` as evenly
  spaced cells. Click a bar or use the arrow keys to select a request.
- **Raw log and parser summary** side by side: what Baseline A sees and what the
  pipeline's model sees instead, with the gap and longest-run fields that separate the
  two database faults.
- **What the models said.** Every stored answer for the log. Each claim in an
  explanation (an error type, a request id, a latency figure) is underlined green if the
  log backs it up and red if not, by the same rules as the evidence score. Selecting an
  answer outlines the requests it cites on the timeline, and says how many of them the
  fault actually broke.

The data comes from `GET /api/explorer/{log_name}`, built in
`incident_response/explorer.py`. A test holds its claim checks to the evidence score's
verdicts, so the page and the reported numbers cannot disagree.

---

## Experiments

Several open questions change the prompt rather than the model: does the
spread-versus-clustered hint matter, and does describing healthy latency as a range stop
the `slow_query` false alarms? An experiment answers them by running the same logs,
models and conditions once per combination of the varied factors, each as its own
sweep, then comparing every variant with the all-default one log by log.

```bash
python run_experiment.py --vary hint,latency_range --arms groq:openai/gpt-oss-20b --noise noisy --limit 20
```

It prints each variant's accuracy, false alarms and changed answers against the
baseline, with the exact McNemar p on the paired logs, and the sweep ids for
`analyze.py` and `export_report.py`. It asks before running more than 400 model calls.

The **Experiments** tab does the same with a builder, a history of past experiments, a
chart of accuracy per variant and a comparison table per variant. Expanding a row lists
every log whose answer changed and whether the variant fixed or broke it. Underneath,
**Compare any two sweeps** pairs any two sweeps the same way, for example two log
lengths or sweeps run before experiments existed.

API: `POST /api/experiments`, `GET /api/experiments`, `GET /api/experiments/{id}`,
`GET /api/experiments/{id}/stream` and `GET /api/compare?a=...&b=...`.

---

## Recovery and failure labels

`--recovery` on `evaluate.py`, `diagnose.py` or `run_pipeline.py` (or the checkbox in
the dashboard) also asks the model for one action and target, inside its single call.
The plan is applied to the toy service, the scenario is replayed, and the new log is
checked for health. Nothing real is executed. Because this changes the prompt,
runs with it are not comparable with runs without it.

Every run also gets rule-based problem labels, such as `false_alarm`,
`blamed_red_herring` or `right_but_ungrounded`, shown in the Compare and Runs tabs.

---

## Experiment variants

Each is opt-in, so earlier sweeps stay comparable.

| Option | What it does |
|---|---|
| `--conditions single_agent,pipeline,pipeline_no_spacing` | Adds a pipeline given only the proposal's summary fields, to test whether gains come from structure or from the spacing feature |
| `--conditions ...,tool_agent` | Adds an agent that chooses read-only log tools, up to 5 rounds, and gets one chance to correct citations an automatic check could not confirm. It makes several LLM calls |
| `--no-hint` | Removes the spread-versus-clustered rule from the prompt |
| `--compound` with `generate_logs.py --suite --compound` | Adds two-fault runs, scored as an exact set |
| `--latency-range` | Describes healthy latency as a 20-100ms band instead of a single 45ms figure. Milestone 2 found that the single figure led gpt-oss-20b to call a healthy 48.8ms mean elevated and label stakeholder `no_fault` logs `slow_query`. Also on `diagnose.py`, `run_pipeline.py` and in the dashboard |

### Choosing logs

`--limit N` caps a sweep while keeping an even mix of fault types: it takes one log of
each fault in turn, so `--limit 8` runs two of each rather than the first eight by name.
`--faults pool_exhausted,no_fault` and `--noise clean|noisy` narrow the set before the
cap. The dashboard's **max logs** box and the sweep API's `limit`, `faults` and `noise`
fields do the same.

The summary measures failure spacing on the most common error type and lists other
error types separately, so an unrelated transient cannot extend a burst.

## Real logs

The **Real log** tab accepts JSON lines, key=value or plain text up to 5 MB. Secrets and
personal data are removed first, you can review exactly what will be sent, and the model
sees only a summary and a sample of lines. Results are advisory, low-confidence or
unconfirmed answers ask for a person to investigate, and nothing is stored. Automatic
redaction can miss things, so review the sample before sending logs from a real system.

## Public benchmark: RCAEval RE3

`evaluate_rcaeval.py` asks which service caused each failure, using the
[RCAEval](https://zenodo.org/records/14590730) RE3 archives placed in `backend/external/rcaeval/`
(CC-BY-4.0, not included in this repository). It compares a rules control, a sample of raw log
lines, and a per-service summary, scored by Top-1 and Top-3 accuracy.

```bash
python evaluate_rcaeval.py --per-system 10 --arm groq:qwen/qwen3.8-27b
```

## Docker

No API key is needed: without one, the stack runs on the offline `mock` provider.

```bash
docker compose up --build
```

Then open http://localhost:8080 (the API is on port 8000). To use real providers,
put keys in `backend/.env` and pass the file in:

```bash
docker compose --env-file backend/.env up --build
```

Logs and the run database are kept in `backend/logs` and `backend/data`.
`AVP_WEB_PORT` and `AVP_API_PORT` change the ports. Any Compose v2 works.

### Smoke test

```bash
python3 scripts/docker_smoke.py
```

This builds and starts a separate copy of the stack with no API keys, on ports
18080 and 18000 with empty volumes, so a running stack and its data are untouched.
It checks that:

- the dashboard is served and renders in headless Chrome (skipped if Chrome is not installed)
- a log can be generated
- a mock diagnosis and a mock sweep complete through the dashboard's `/api` proxy
- `backend/tests/check_end_to_end.py` passes against the container

The stack is removed afterwards; `--keep` leaves it running. It exits non-zero
on any failure, and CI runs it on every push.

## Tests

Offline checks that make no API calls. Run all of them with one command (Python 3.11+, from any directory):

```bash
python backend/tests/run_all.py
```

It runs every `backend/tests/check_*.py`, prints a pass/fail summary per script and exits
non-zero if any fail. For `check_end_to_end.py` it starts the API on port 8123 from a
temporary copy of `backend/` with no `.env`, data, logs or `*_API_KEY` variables, then shuts
it down, so your own keys and run history are never touched. Port 8123 must be free.

Pass part of a name to run a subset, and `-v` to see every check line:

```bash
python backend/tests/run_all.py scoring end_to_end -v
```

---

## Cost

Per full sweep of 16 logs × 2 conditions = 32 calls, roughly 1.1k input / 450
output tokens each:

| Model | Per sweep |
|---|---|
| `claude-opus-5-5` | ~$0.45 (higher with thinking tokens) |
| `claude-sonnet-5-5` | ~$0.21 |
| `claude-haiku-5-5` | ~$0.01 |
| Groq free tier | free |

Scaling to n=50 runs per fault type across four models is still under $15, and
free if the Claude arms are left out.

---

## What to run to get an actual result

```bash
python generate_logs.py --suite --runs-per-fault 10 --noise
```

```bash
python evaluate.py --arms groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b,anthropic:claude-haiku-5-5
```

Read the **Pipeline minus baseline** block at the end. The hypothesis is that
the delta is ~0 on strong models and positive on weak ones. A flat delta across
every capability level is a real negative result, and a stronger one than 100%
vs 100% on sixteen logs.

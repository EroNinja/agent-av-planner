import { useEffect, useMemo, useState } from "react";
import {
  api,
  streamSSE,
  type ExperimentEvent,
  type FactorInfo,
  type LogInfo,
  type ProviderInfo,
  type VariantInfo,
} from "../../lib/api";
import { CONDITION_LABELS, FAULT_LABELS } from "../../lib/theme";

interface Props {
  providers: ProviderInfo[];
  logs: LogInfo[];
  onFinished: (experimentId: string) => void;
}

const CONDITIONS = ["single_agent", "pipeline", "pipeline_no_spacing", "tool_agent"] as const;
const FACTOR_TITLES: Record<string, string> = {
  hint: "Spread-versus-clustered hint",
  latency_range: "Healthy latency as a range",
};
// Above this many model calls, ask before starting: free tiers run out.
const CONFIRM_ABOVE = 400;

interface Progress {
  completed: number;
  total: number;
  variant: VariantInfo | null;
  position: number;
}

/** Set up a grid of prompt variants and run it as one sweep per variant. */
export default function ExperimentBuilder({ providers, logs, onFinished }: Props) {
  const [factors, setFactors] = useState<FactorInfo[]>([]);
  const [vary, setVary] = useState<string[]>(["hint", "latency_range"]);
  const [name, setName] = useState("");
  const [arms, setArms] = useState<string[]>([]);
  const [pickProvider, setPickProvider] = useState("mock");
  const [pickModel, setPickModel] = useState("");
  const [conditions, setConditions] = useState<string[]>(["single_agent", "pipeline"]);
  const [noise, setNoise] = useState<"all" | "clean" | "noisy">("noisy");
  const [faults, setFaults] = useState<string[]>([]);
  const [length, setLength] = useState<number | null>(null);
  const [limit, setLimit] = useState(0);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [feed, setFeed] = useState<ExperimentEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .experimentFactors()
      .then((response) => setFactors(response.factors))
      .catch((exc) => setError(String(exc)));
  }, []);

  const providerInfo = providers.find((info) => info.provider === pickProvider);
  useEffect(() => setPickModel(providerInfo?.default_model ?? ""), [pickProvider, providerInfo?.default_model]);

  useEffect(() => {
    const real = providers.find((info) => info.available && info.provider !== "mock");
    if (!arms.length) {
      const first = real ?? providers.find((info) => info.provider === "mock");
      if (first) setArms([`${first.provider}:${first.default_model}`]);
    }
  }, [providers.length]);

  const lengths = useMemo(() => [...new Set(logs.map((log) => log.request_count))].sort((x, y) => x - y), [logs]);
  const allFaults = useMemo(() => [...new Set(logs.map((log) => log.true_fault))].sort(), [logs]);

  const matching = logs.filter(
    (log) =>
      (noise === "all" || (noise === "noisy") === log.noise) &&
      (!faults.length || faults.includes(log.true_fault)) &&
      (length === null || log.request_count === length),
  );
  const nLogs = limit > 0 ? Math.min(limit, matching.length) : matching.length;
  const nVariants = 2 ** vary.length;
  const total = nLogs * arms.length * conditions.length * nVariants;
  const mixesMock = arms.some((arm) => arm.startsWith("mock:")) && arms.some((arm) => !arm.startsWith("mock:"));

  function toggle(list: string[], value: string, on: boolean): string[] {
    return on ? [...new Set([...list, value])] : list.filter((item) => item !== value);
  }

  function addArm() {
    const key = `${pickProvider}:${pickModel}`;
    if (!arms.includes(key)) setArms([...arms, key]);
  }

  async function start() {
    if (!total || mixesMock) return;
    if (total > CONFIRM_ABOVE && !window.confirm(`This experiment makes ${total} model calls. Start it?`)) return;
    setRunning(true);
    setError(null);
    setFeed([]);
    try {
      const started = await api.startExperiment({
        name,
        vary,
        arms,
        conditions,
        noise,
        faults: faults.length ? faults : null,
        request_count: length,
        limit,
      });
      setProgress({ completed: 0, total: started.total, variant: started.variants[0] ?? null, position: 0 });
      await streamSSE<ExperimentEvent>(`/api/experiments/${started.experiment_id}/stream`, { method: "GET" }, (event) => {
        if (event.type === "variant_start") {
          setProgress((current) => current && { ...current, variant: event.variant ?? null, position: event.position ?? 0 });
        } else if (event.type === "cell") {
          setProgress((current) => current && { ...current, completed: event.experiment_completed ?? current.completed });
          setFeed((current) => [event, ...current].slice(0, 40));
        } else if (event.type === "arm_failed" || event.type === "error") {
          setFeed((current) => [event, ...current].slice(0, 40));
        }
      });
      onFinished(started.experiment_id);
    } catch (exc) {
      setError(String(exc));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="experiment-builder">
      <section>
        <h4>What to vary</h4>
        {factors.map((factor) => (
          <label className="toggle" key={factor.name}>
            <input
              type="checkbox"
              checked={vary.includes(factor.name)}
              onChange={(event) => setVary(toggle(vary, factor.name, event.target.checked))}
            />
            <span>
              {FACTOR_TITLES[factor.name] ?? factor.name}
              <span className="muted"> ({factor.levels.map((level) => level.label).join(" vs ")})</span>
            </span>
          </label>
        ))}
        <div className="muted">
          {nVariants} variant{nVariants === 1 ? "" : "s"}. The first keeps every default, and the others are compared
          against it.
        </div>
      </section>

      <section>
        <h4>Models</h4>
        <div className="row">
          <select value={pickProvider} onChange={(event) => setPickProvider(event.target.value)} style={{ width: 130 }}>
            {providers.map((info) => (
              <option key={info.provider} value={info.provider} disabled={!info.available}>
                {info.label}
                {info.available ? "" : " (no key)"}
              </option>
            ))}
          </select>
          <select value={pickModel} onChange={(event) => setPickModel(event.target.value)} style={{ flex: 1, minWidth: 160 }}>
            {(providerInfo?.models ?? []).map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
          <button onClick={addArm} disabled={!providerInfo?.available}>
            Add
          </button>
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          {arms.map((arm) => (
            <button key={arm} className="log-chip" title="click to remove" onClick={() => setArms(arms.filter((item) => item !== arm))}>
              <span className="mono">{arm}</span> ✕
            </button>
          ))}
          {!arms.length && <span className="muted">Add at least one model.</span>}
        </div>
        {mixesMock && <div className="bad-text" style={{ fontSize: 12 }}>The offline mock cannot be mixed with real models.</div>}
      </section>

      <section>
        <h4>Conditions</h4>
        {CONDITIONS.map((condition) => (
          <label className="toggle" key={condition}>
            <input
              type="checkbox"
              checked={conditions.includes(condition)}
              onChange={(event) => setConditions(toggle(conditions, condition, event.target.checked))}
            />
            {CONDITION_LABELS[condition]}
            {condition === "tool_agent" && <span className="muted">(several calls per log)</span>}
          </label>
        ))}
      </section>

      <section>
        <h4>Logs</h4>
        <div className="row">
          <select value={noise} onChange={(event) => setNoise(event.target.value as typeof noise)} style={{ width: 130 }}>
            <option value="noisy">noisy only</option>
            <option value="clean">clean only</option>
            <option value="all">clean + noisy</option>
          </select>
          <select
            value={length ?? ""}
            onChange={(event) => setLength(event.target.value ? Number(event.target.value) : null)}
            style={{ width: 140 }}
          >
            <option value="">any length</option>
            {lengths.map((value) => (
              <option key={value} value={value}>
                {value} requests
              </option>
            ))}
          </select>
          <label className="toggle" title="Balanced across fault types. 0 uses every matching log.">
            max logs
            <input
              type="number"
              min={0}
              value={limit}
              style={{ width: 64 }}
              onChange={(event) => setLimit(Math.max(0, Number(event.target.value) || 0))}
            />
          </label>
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          {allFaults.map((fault) => (
            <label className="toggle" key={fault}>
              <input
                type="checkbox"
                checked={!faults.length || faults.includes(fault)}
                onChange={(event) => {
                  const current = faults.length ? faults : allFaults;
                  const next = toggle(current, fault, event.target.checked);
                  setFaults(next.length === allFaults.length ? [] : next);
                }}
              />
              {FAULT_LABELS[fault] ?? fault}
            </label>
          ))}
        </div>
      </section>

      <section>
        <h4>Run</h4>
        <input
          type="text"
          placeholder="name, e.g. latency range on gpt-oss-20b"
          value={name}
          onChange={(event) => setName(event.target.value)}
          style={{ width: "100%" }}
        />
        <div className="plan-line">
          {nVariants} variants × {nLogs} logs × {arms.length} model{arms.length === 1 ? "" : "s"} × {conditions.length}{" "}
          condition{conditions.length === 1 ? "" : "s"} = <strong>{total}</strong> model calls
        </div>
        <button className="primary" onClick={start} disabled={running || !total || mixesMock}>
          {running ? "Running…" : "Start experiment"}
        </button>
      </section>

      {error && <div className="banner err">{error}</div>}

      {progress && (
        <section>
          <div className="spread" style={{ marginBottom: 5 }}>
            <span className="muted">
              variant {progress.position + 1} of {nVariants}: {progress.variant?.label ?? "…"}
            </span>
            <span className="muted">
              {progress.completed} / {progress.total}
            </span>
          </div>
          <div className="progress">
            <span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} />
          </div>
          <div className="feed">
            {feed.map((event, index) => (
              <div key={index} className="mono">
                {event.type === "cell"
                  ? `${event.api_error ? "FAIL" : event.correct ? "ok  " : "MISS"} ${event.log_name} ${event.condition} -> ${event.predicted_fault}`
                  : `!! ${event.arm ?? ""} ${event.error ?? event.message ?? ""}`}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

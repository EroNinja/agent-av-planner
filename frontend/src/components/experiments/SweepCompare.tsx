import { useEffect, useState } from "react";
import { api, type SweepComparison, type SweepInfo } from "../../lib/api";
import { pct } from "../../lib/theme";
import ComparisonTable from "./ComparisonTable";

interface Props {
  /** Bumped by the parent when new sweeps may exist. */
  refreshKey: number;
}

function describe(sweep: SweepInfo): string {
  const when = sweep.started_at ? new Date(sweep.started_at).toLocaleString() : "unknown time";
  return `${sweep.sweep_id} · ${when} · ${sweep.n_runs} runs · ${pct(sweep.accuracy)}`;
}

/** Pick any two sweeps and compare them log by log. */
export default function SweepCompare({ refreshKey }: Props) {
  const [sweeps, setSweeps] = useState<SweepInfo[]>([]);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [result, setResult] = useState<SweepComparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api
      .sweepList()
      .then((response) => {
        setSweeps(response.sweeps);
        if (response.sweeps.length >= 2) {
          setA((current) => current || response.sweeps[1].sweep_id);
          setB((current) => current || response.sweeps[0].sweep_id);
        }
      })
      .catch((exc) => setError(String(exc)));
  }, [refreshKey]);

  async function run() {
    if (!a || !b || a === b) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await api.compare(a, b));
    } catch (exc) {
      setError(String(exc));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  function swap() {
    setA(b);
    setB(a);
    setResult(null);
  }

  if (sweeps.length < 2) {
    return <div className="muted">Run at least two sweeps to compare them.</div>;
  }

  return (
    <div>
      <div className="compare-pickers">
        <label>
          <span>A</span>
          <select value={a} onChange={(event) => setA(event.target.value)}>
            {sweeps.map((sweep) => (
              <option key={sweep.sweep_id} value={sweep.sweep_id}>
                {describe(sweep)}
              </option>
            ))}
          </select>
        </label>
        <button onClick={swap} title="Swap A and B">
          ⇄
        </button>
        <label>
          <span>B</span>
          <select value={b} onChange={(event) => setB(event.target.value)}>
            {sweeps.map((sweep) => (
              <option key={sweep.sweep_id} value={sweep.sweep_id}>
                {describe(sweep)}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" onClick={run} disabled={loading || !a || !b || a === b}>
          {loading ? "Comparing…" : "Compare"}
        </button>
      </div>
      {a === b && <div className="muted" style={{ marginTop: 8 }}>Pick two different sweeps.</div>}
      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      {result && (
        <div style={{ marginTop: 14 }}>
          <ComparisonTable comparison={result} labelA={`sweep ${result.sweep_a}`} labelB={`sweep ${result.sweep_b}`} />
        </div>
      )}
    </div>
  );
}

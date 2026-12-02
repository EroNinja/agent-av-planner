import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type ExperimentDetail } from "../../lib/api";
import { CONDITION_LABELS, pct } from "../../lib/theme";
import ComparisonTable from "./ComparisonTable";

interface Props {
  experiment: ExperimentDetail;
}

// One colour per variant, in grid order. The first is the baseline.
const VARIANT_COLORS = ["#898781", "#2a78d6", "#eb6834", "#1baf7a", "#6250d6", "#eda100", "#d03b3b", "#0ca30c"];
const AXIS = { fill: "var(--text-muted)", fontSize: 11 };

function shortModel(model: string): string {
  return model.replace(/^openai\//, "");
}

/**
 * Accuracy for every variant side by side, then each variant against the
 * baseline log by log. The chart shows the size of a change; the tables say
 * whether it is more than noise.
 */
export default function ExperimentResults({ experiment }: Props) {
  const baseline = experiment.sweeps[0];

  const chart = useMemo(() => {
    if (!baseline) return { rows: [], series: [] as string[] };
    const rows = new Map<string, Record<string, number | string>>();
    const series = [baseline.variant.label, ...experiment.comparisons.map((comparison) => comparison.variant.label)];
    experiment.comparisons.forEach((comparison) => {
      comparison.groups.forEach((group) => {
        const key = `${shortModel(group.model)} · ${CONDITION_LABELS[group.condition] ?? group.condition}`;
        const row = rows.get(key) ?? { group: key };
        if (group.accuracy_a.rate !== null) row[baseline.variant.label] = group.accuracy_a.rate;
        if (group.accuracy_b.rate !== null) row[comparison.variant.label] = group.accuracy_b.rate;
        rows.set(key, row);
      });
    });
    return { rows: [...rows.values()], series };
  }, [experiment, baseline]);

  const sweepIds = experiment.sweeps.map((sweep) => sweep.sweep_id).join(",");
  const spec = experiment.spec as {
    arms?: string[];
    conditions?: string[];
    n_logs?: number;
    noise?: string;
  };

  return (
    <div>
      <div className="answer-meta" style={{ marginTop: 0 }}>
        <span className={`pill ${experiment.status === "done" ? "good" : experiment.status === "running" ? "muted" : "bad"}`}>
          {experiment.status}
        </span>
        <span>{experiment.sweeps.length} variants</span>
        {spec.n_logs !== undefined && <span>{spec.n_logs} logs ({spec.noise})</span>}
        {spec.arms && <span className="mono">{spec.arms.join(", ")}</span>}
        <span className="muted">started {new Date(experiment.created_at).toLocaleString()}</span>
        <span style={{ marginLeft: "auto" }} className="row">
          <a className="button" href={api.reportUrl(sweepIds, "markdown")} download>
            Report table
          </a>
          <a className="button" href={api.reportUrl(sweepIds, "csv")} download>
            CSV
          </a>
        </span>
      </div>

      <table className="data" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th />
            <th>variant</th>
            <th className="mono">sweep</th>
            <th style={{ textAlign: "right" }}>runs</th>
            <th style={{ textAlign: "right" }}>accuracy, all models</th>
          </tr>
        </thead>
        <tbody>
          {experiment.sweeps.map((sweep, index) => (
            <tr key={sweep.sweep_id}>
              <td>
                <span className="swatch" style={{ background: VARIANT_COLORS[index % VARIANT_COLORS.length] }} />
              </td>
              <td>
                {sweep.variant.label}
                {index === 0 && <span className="muted"> (baseline)</span>}
              </td>
              <td className="mono">{sweep.sweep_id}</td>
              <td className="num">{sweep.n_runs}</td>
              <td className="num">{pct(sweep.accuracy, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {chart.rows.length > 0 && (
        <div style={{ width: "100%", height: 260, marginTop: 16 }}>
          <ResponsiveContainer>
            <BarChart data={chart.rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="group" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                domain={[0, 1]}
                tickFormatter={(value: number) => `${Math.round(value * 100)}%`}
              />
              <Tooltip
                formatter={(value: number) => pct(value, 1)}
                contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border-strong)", fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {chart.series.map((label, index) => (
                <Bar
                  key={label}
                  dataKey={label}
                  fill={VARIANT_COLORS[index % VARIANT_COLORS.length]}
                  radius={[2, 2, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {experiment.comparisons.map((comparison) => (
        <div key={comparison.sweep_id} className="comparison-block">
          <h4>
            {comparison.variant.label} <span className="muted">vs {baseline?.variant.label}</span>
          </h4>
          <ComparisonTable comparison={comparison} labelA={baseline?.variant.label ?? "baseline"} labelB={comparison.variant.label} />
        </div>
      ))}
      {!experiment.comparisons.length && (
        <div className="muted" style={{ marginTop: 12 }}>
          {experiment.sweeps.length < 2
            ? "This experiment has a single variant, so there is nothing to compare."
            : "No variant has results yet."}
        </div>
      )}
    </div>
  );
}

import type { ExperimentRecord } from "../../lib/api";
import { pct } from "../../lib/theme";

interface Props {
  experiments: ExperimentRecord[];
  selected: string | null;
  onSelect: (id: string) => void;
}

/** Past experiments, newest first, with each variant's accuracy at a glance. */
export default function ExperimentList({ experiments, selected, onSelect }: Props) {
  if (!experiments.length) {
    return <div className="muted">No experiments yet. Set one up on the left.</div>;
  }

  return (
    <div className="experiment-list" role="listbox" aria-label="Experiments">
      {experiments.map((experiment) => {
        const accuracies = experiment.sweeps.map((sweep) => sweep.accuracy);
        const base = accuracies[0];
        return (
          <button
            key={experiment.id}
            role="option"
            aria-selected={experiment.id === selected}
            className={`experiment-item${experiment.id === selected ? " active" : ""}`}
            onClick={() => onSelect(experiment.id)}
          >
            <div className="spread">
              <strong>{experiment.name}</strong>
              <span
                className={`pill ${experiment.status === "done" ? "good" : experiment.status === "running" ? "muted" : "bad"}`}
              >
                {experiment.status}
              </span>
            </div>
            <div className="muted">
              {new Date(experiment.created_at).toLocaleString()} · {experiment.sweeps.length} variants ·{" "}
              <span className="mono">{experiment.id}</span>
            </div>
            <div className="variant-strip">
              {experiment.sweeps.map((sweep, index) => {
                const change = index > 0 && base !== null && sweep.accuracy !== null ? sweep.accuracy - base : null;
                return (
                  <span key={sweep.sweep_id} title={sweep.variant.label}>
                    {pct(sweep.accuracy)}
                    {change !== null && change !== 0 && (
                      <span className={change > 0 ? "good-text" : "bad-text"}>
                        {" "}
                        {change > 0 ? "+" : ""}
                        {(change * 100).toFixed(0)}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </button>
        );
      })}
    </div>
  );
}

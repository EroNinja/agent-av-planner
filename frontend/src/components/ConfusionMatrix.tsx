import type { ConfusionMatrix as Matrix } from "../lib/api";
import { FAULT_LABELS, num, pct } from "../lib/theme";

interface Props {
  title: string;
  matrix: Matrix | undefined;
}

const SHORT: Record<string, string> = {
  dependency_down: "dep. down",
  pool_exhausted: "pool exh.",
  slow_query: "slow query",
  no_fault: "no fault",
  unparsed: "unparsed",
};

function label(name: string): string {
  return SHORT[name] ?? FAULT_LABELS[name] ?? name.replace(/_/g, " ");
}

/** Shade by share of the row: right answers green, mistakes red. Zero stays blank. */
function shade(count: number, rowTotal: number, onDiagonal: boolean): string | undefined {
  if (!count || !rowTotal) return undefined;
  const strength = Math.round(12 + (count / rowTotal) * 48);
  const colour = onDiagonal ? "var(--good)" : "var(--critical)";
  return `color-mix(in srgb, ${colour} ${strength}%, transparent)`;
}

export default function ConfusionMatrix({ title, matrix }: Props) {
  if (!matrix || !matrix.rows.length) {
    return (
      <div className="muted" style={{ fontSize: 12 }}>
        {title}: no scored runs.
      </div>
    );
  }

  return (
    <div>
      <div className="spread" style={{ marginBottom: 6 }}>
        <strong style={{ fontSize: 13 }}>{title}</strong>
        <span className="muted" style={{ fontSize: 12 }}>
          macro F1 {num(matrix.macro_f1)}
        </span>
      </div>
      <div className="scrollx">
      <table className="data" aria-label={`${title} confusion matrix`}>
        <thead>
          <tr>
            <th title="rows are the true fault, columns the predicted one">true \ pred.</th>
            {matrix.columns.map((column) => (
              <th key={column} style={{ textAlign: "right" }}>
                {label(column)}
              </th>
            ))}
            <th style={{ textAlign: "right" }}>recall</th>
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((truth) => {
            const row = matrix.counts[truth] ?? {};
            const total = Object.values(row).reduce((sum, value) => sum + value, 0);
            return (
              <tr key={truth}>
                <td>{label(truth)}</td>
                {matrix.columns.map((column) => {
                  const count = row[column] ?? 0;
                  return (
                    <td
                      key={column}
                      className="num"
                      title={`${count} of ${total} ${label(truth)} runs predicted as ${label(column)}`}
                      style={{ background: shade(count, total, column === truth) }}
                    >
                      {count || <span className="muted">0</span>}
                    </td>
                  );
                })}
                <td className="num">{pct(matrix.per_class[truth]?.recall)}</td>
              </tr>
            );
          })}
          <tr>
            <td className="muted">precision</td>
            {matrix.columns.map((column) => (
              <td key={column} className="num muted">
                {pct(matrix.per_class[column]?.precision)}
              </td>
            ))}
            <td />
          </tr>
        </tbody>
      </table>
      </div>
    </div>
  );
}

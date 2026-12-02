import { Fragment, useState } from "react";
import type { ComparisonGroup, RateStat, SweepComparison } from "../../lib/api";
import { CONDITION_LABELS, FAULT_LABELS, num, pct } from "../../lib/theme";

interface Props {
  comparison: SweepComparison;
  labelA: string;
  labelB: string;
}

function rate(stat: RateStat): string {
  return stat.rate === null ? "—" : pct(stat.rate, 1);
}

function interval(stat: RateStat): string {
  return stat.ci95 ? `[${pct(stat.ci95[0])}, ${pct(stat.ci95[1])}]` : "";
}

function deltaClass(delta: number | null, higherIsBetter = true): string {
  if (delta === null || delta === 0) return "";
  return (delta > 0) === higherIsBetter ? "good-text" : "bad-text";
}

function fault(name: string | null): string {
  return name ? FAULT_LABELS[name] ?? name : "unparsed";
}

function rowKey(group: ComparisonGroup): string {
  return `${group.provider}:${group.model}|${group.condition}`;
}

/**
 * Two sweeps paired log by log. Each row is one model and condition: accuracy
 * on both sides, the change, the exact McNemar p on the discordant pairs and
 * false alarms on no_fault logs. Expanding a row lists every log whose answer
 * changed, which is where the story behind a delta usually is.
 */
export default function ComparisonTable({ comparison, labelA, labelB }: Props) {
  const [open, setOpen] = useState<string | null>(null);

  if (!comparison.groups.length) {
    return (
      <div className="muted">
        These sweeps share no model, condition and log, so there is nothing to pair. Compare sweeps run on the same
        logs.
      </div>
    );
  }

  return (
    <div>
      <div className="answer-meta" style={{ marginTop: 0, marginBottom: 8 }}>
        <span>
          <strong>A</strong> {labelA}
        </span>
        <span>
          <strong>B</strong> {labelB}
        </span>
        <span className="muted">
          {comparison.n_shared} paired runs
          {comparison.only_in_a || comparison.only_in_b
            ? `, ${comparison.only_in_a} only in A and ${comparison.only_in_b} only in B left out`
            : ""}
        </span>
      </div>
      <div className="scrollx">
        <table className="data comparison-table">
          <thead>
            <tr>
              <th className="mono">model</th>
              <th>condition</th>
              <th style={{ textAlign: "right" }}>pairs</th>
              <th style={{ textAlign: "right" }}>accuracy A</th>
              <th style={{ textAlign: "right" }}>accuracy B</th>
              <th style={{ textAlign: "right" }}>change</th>
              <th style={{ textAlign: "right" }} title="Logs only A got right / only B got right">
                only A / B
              </th>
              <th style={{ textAlign: "right" }} title="Exact McNemar on the discordant pairs">
                p
              </th>
              <th style={{ textAlign: "right" }} title="Share of no_fault logs labelled as a fault">
                false alarms
              </th>
              <th style={{ textAlign: "right" }}>malformed</th>
              <th style={{ textAlign: "right" }}>evidence</th>
              <th style={{ textAlign: "right" }}>tokens in</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {comparison.groups.map((group) => {
              const key = rowKey(group);
              const alarms =
                group.false_alarms_a.rate !== null && group.false_alarms_b.rate !== null
                  ? group.false_alarms_b.rate - group.false_alarms_a.rate
                  : null;
              return (
                <Fragment key={key}>
                  <tr>
                    <td className="mono">{group.model}</td>
                    <td>{CONDITION_LABELS[group.condition] ?? group.condition}</td>
                    <td className="num">{group.n_pairs}</td>
                    <td className="num" title={interval(group.accuracy_a)}>
                      {rate(group.accuracy_a)}
                    </td>
                    <td className="num" title={interval(group.accuracy_b)}>
                      {rate(group.accuracy_b)}
                    </td>
                    <td className={`num ${deltaClass(group.delta)}`}>
                      {group.delta === null ? "—" : `${group.delta > 0 ? "+" : ""}${(group.delta * 100).toFixed(1)} pts`}
                    </td>
                    <td className="num">
                      {group.only_a} / {group.only_b}
                    </td>
                    <td className="num">
                      <span className={group.p < 0.05 ? "significant" : ""}>{group.p < 0.001 ? "<0.001" : num(group.p, 3)}</span>
                    </td>
                    <td className={`num ${deltaClass(alarms, false)}`}>
                      {group.false_alarms_a.n
                        ? `${rate(group.false_alarms_a)} → ${rate(group.false_alarms_b)}`
                        : "—"}
                    </td>
                    <td className="num">
                      {group.malformed_a} → {group.malformed_b}
                    </td>
                    <td className="num">
                      {group.evidence_a === null ? "—" : pct(group.evidence_a)} →{" "}
                      {group.evidence_b === null ? "—" : pct(group.evidence_b)}
                    </td>
                    <td className="num">
                      {group.tokens_in_a === null ? "—" : Math.round(group.tokens_in_a)} →{" "}
                      {group.tokens_in_b === null ? "—" : Math.round(group.tokens_in_b)}
                    </td>
                    <td>
                      {group.changed.length > 0 ? (
                        <button className="link-button" onClick={() => setOpen(open === key ? null : key)}>
                          {open === key ? "hide" : `${group.changed.length} changed`}
                        </button>
                      ) : (
                        <span className="muted">no changes</span>
                      )}
                    </td>
                  </tr>
                  {open === key && (
                    <tr className="changed-row">
                      <td colSpan={13}>
                        <table className="data nested">
                          <thead>
                            <tr>
                              <th className="mono">log</th>
                              <th>true fault</th>
                              <th>A said</th>
                              <th>B said</th>
                              <th>effect</th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.changed.map((item) => (
                              <tr key={item.log_name}>
                                <td className="mono">{item.log_name}</td>
                                <td>{fault(item.true_fault)}</td>
                                <td className={item.correct_a ? "good-text" : "bad-text"}>{fault(item.predicted_a)}</td>
                                <td className={item.correct_b ? "good-text" : "bad-text"}>{fault(item.predicted_b)}</td>
                                <td className="muted">
                                  {item.correct_a === item.correct_b
                                    ? "still wrong, different label"
                                    : item.correct_b
                                      ? "fixed by B"
                                      : "broken by B"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

import type { ExplorerView } from "../../lib/api";
import { num } from "../../lib/theme";

interface Props {
  summary: ExplorerView["summary"];
  healthyBand: [number, number];
  onSelect: (requestId: number) => void;
}

function Ids({ ids, onSelect }: { ids: number[]; onSelect: (requestId: number) => void }) {
  if (!ids.length) return <span className="muted">none</span>;
  return (
    <span className="id-list">
      {ids.map((id) => (
        <button key={id} className="id-chip" onClick={() => onSelect(id)} title={`Show request ${id}`}>
          {id}
        </button>
      ))}
    </span>
  );
}

/**
 * The Log Correlator's summary: what the pipeline's model was shown instead of
 * the raw log. Laid out as the fields that decide the diagnosis, with the
 * spacing fields that separate a burst from a spread-out fault called out.
 */
export default function SummaryPanel({ summary, healthyBand, onSelect }: Props) {
  const spacing = summary.error_id_spacing;
  const [low, high] = healthyBand;
  const mean = summary.latency_ms_mean;
  const latencyNote =
    mean > high ? `above the ${low}-${high} ms healthy band` : mean < low ? "below the healthy band" : "inside the healthy band";

  return (
    <dl className="summary-grid">
      <dt>requests</dt>
      <dd>
        {summary.total_requests} total, {summary.ok_count} ok, {summary.error_count} errors
      </dd>

      <dt>errors by type</dt>
      <dd>
        {Object.entries(summary.error_type_counts).length
          ? Object.entries(summary.error_type_counts).map(([name, count]) => (
              <span key={name} className="mono" style={{ marginRight: 10 }}>
                {name} × {count}
              </span>
            ))
          : <span className="muted">no errors</span>}
      </dd>

      <dt>dominant type</dt>
      <dd className="mono">{summary.dominant_error_type ?? "—"}</dd>

      <dt>failing ids</dt>
      <dd>
        <Ids ids={summary.error_request_ids} onSelect={onSelect} />
      </dd>

      <dt title="Distances between consecutive failures of the dominant type">gaps</dt>
      <dd className="mono">{spacing.gaps.length ? spacing.gaps.join(", ") : "—"}</dd>

      <dt>mean gap</dt>
      <dd>{spacing.mean_gap === null ? "—" : num(spacing.mean_gap)}</dd>

      <dt title="Longest run of consecutive failing ids: high for a burst, 1 for a spread-out fault">
        longest run
      </dt>
      <dd>
        <strong>{spacing.max_contiguous_run}</strong>
        <span className="muted">
          {" "}
          {spacing.max_contiguous_run >= 4 ? "a contiguous burst" : spacing.max_contiguous_run ? "spread out" : ""}
        </span>
      </dd>

      <dt>isolated errors</dt>
      <dd>
        {summary.isolated_errors?.length ? (
          summary.isolated_errors.map((item) => (
            <div key={item.error_type}>
              <span className="mono">{item.error_type}</span> on <Ids ids={item.request_ids} onSelect={onSelect} />
            </div>
          ))
        ) : (
          <span className="muted">none</span>
        )}
        {summary.only_isolated_errors && <div className="muted">only isolated errors: reads as no fault</div>}
      </dd>

      <dt>latency</dt>
      <dd>
        mean {num(mean, 1)} ms, p90 {num(summary.latency_ms_p90, 1)} ms, max {num(summary.latency_ms_max, 1)} ms
        <div className="muted">{latencyNote}</div>
      </dd>

      <dt>warnings</dt>
      <dd>
        {summary.warning_count}
        {summary.sample_warnings.length > 0 && (
          <div className="muted" style={{ fontSize: 12 }}>
            {summary.sample_warnings.join(" · ")}
          </div>
        )}
      </dd>
    </dl>
  );
}

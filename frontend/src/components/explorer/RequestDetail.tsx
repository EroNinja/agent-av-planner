import type { ExplorerAnswer, Timeline } from "../../lib/api";
import { ROLE_COLORS, ROLE_LABELS } from "../../lib/theme";

interface Props {
  timeline: Timeline;
  requestId: number;
  answers: ExplorerAnswer[];
  onClose: () => void;
  onStep: (requestId: number) => void;
}

/** Everything known about one request, and which answers cite it as failed. */
export default function RequestDetail({ timeline, requestId, answers, onClose, onStep }: Props) {
  const index = timeline.requests.findIndex((request) => request.request_id === requestId);
  const request = timeline.requests[index];
  if (!request) return null;

  const citing = answers.filter((answer) => answer.cited_failure_ids.includes(requestId));
  const following = timeline.warnings.filter((warning) => warning.after_request === requestId);
  const previous = timeline.requests[index - 1];
  const next = timeline.requests[index + 1];

  return (
    <div className="request-detail">
      <div className="spread">
        <strong>
          <span className="dot" style={{ background: ROLE_COLORS[request.role] }} /> request {request.request_id}
          <span className="muted" style={{ fontWeight: 400 }}>
            {" "}
            · {ROLE_LABELS[request.role]}
          </span>
        </strong>
        <span className="row" style={{ gap: 4 }}>
          <button disabled={!previous} onClick={() => previous && onStep(previous.request_id)} title="Previous request">
            ←
          </button>
          <button disabled={!next} onClick={() => next && onStep(next.request_id)} title="Next request">
            →
          </button>
          <button onClick={onClose} title="Clear selection">
            ✕
          </button>
        </span>
      </div>
      <dl className="summary-grid compact">
        <dt>status</dt>
        <dd>{request.status}</dd>
        <dt>latency</dt>
        <dd>{request.latency_ms === null ? "—" : `${request.latency_ms.toFixed(2)} ms`}</dd>
        <dt>time</dt>
        <dd>{request.t_ms === null ? "—" : `+${(request.t_ms / 1000).toFixed(3)} s`}</dd>
        {request.error_type && (
          <>
            <dt>error</dt>
            <dd className="mono">{request.error_type}</dd>
          </>
        )}
        {request.message && (
          <>
            <dt>message</dt>
            <dd>{request.message}</dd>
          </>
        )}
        <dt>log line</dt>
        <dd>{request.line}</dd>
        {following.length > 0 && (
          <>
            <dt>then</dt>
            <dd>
              {following.map((warning) => (
                <div key={warning.line} className="muted">
                  {warning.component ? `[${warning.component}] ` : ""}
                  {warning.message}
                </div>
              ))}
            </dd>
          </>
        )}
        <dt>cited by</dt>
        <dd>
          {citing.length
            ? citing.map((answer) => `${answer.model} (${answer.condition})`).join(", ")
            : <span className="muted">no answer cites it as failed</span>}
        </dd>
      </dl>
    </div>
  );
}

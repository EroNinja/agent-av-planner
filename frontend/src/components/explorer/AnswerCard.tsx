import type { ExplorerAnswer } from "../../lib/api";
import { CLAIM_LABELS, CONDITION_LABELS, FAULT_LABELS, pct } from "../../lib/theme";

interface Props {
  answer: ExplorerAnswer;
  trueFault: string;
  active: boolean;
  onActivate: () => void;
  onSelectRequest: (requestId: number) => void;
}

function verdict(answer: ExplorerAnswer): { text: string; tone: string } {
  if (answer.api_error) return { text: "API failure", tone: "muted" };
  if (answer.truncated && !answer.predicted_fault) return { text: "cut off", tone: "bad" };
  if (answer.malformed && !answer.predicted_fault) return { text: "unusable", tone: "bad" };
  return answer.correct ? { text: "correct", tone: "good" } : { text: "wrong", tone: "bad" };
}

/**
 * One stored answer about this log. Each checkable claim in the explanation is
 * underlined in place: green when the log backs it up, red when it does not,
 * with the reason on hover.
 */
export default function AnswerCard({ answer, trueFault, active, onActivate, onSelectRequest }: Props) {
  const status = verdict(answer);
  const unsupported = answer.claims.filter((claim) => !claim.supported).length;

  return (
    <article className={`answer-card${active ? " active" : ""}`} onClick={onActivate}>
      <header className="spread">
        <div>
          <span className="mono">{answer.model}</span>
          <span className="muted"> · {CONDITION_LABELS[answer.condition] ?? answer.condition}</span>
        </div>
        <span className={`pill ${status.tone}`}>{status.text}</span>
      </header>

      <div className="answer-meta">
        <span>
          said <strong>{answer.predicted_fault ? FAULT_LABELS[answer.predicted_fault] ?? answer.predicted_fault : "—"}</strong>
          {answer.predicted_fault !== trueFault && answer.predicted_fault && (
            <span className="muted"> (was {FAULT_LABELS[trueFault] ?? trueFault})</span>
          )}
        </span>
        <span>confidence {pct(answer.confidence)}</span>
        <span>
          evidence {answer.evidence_score === null ? "—" : pct(answer.evidence_score)}
          {unsupported > 0 && <span className="bad-text"> · {unsupported} unsupported</span>}
        </span>
        {answer.sweep_id && <span className="muted mono">sweep {answer.sweep_id}</span>}
      </div>

      {answer.explanation ? (
        <p className="explanation">
          {answer.segments.map((segment, index) => {
            if (segment.claim === undefined) return <span key={index}>{segment.text}</span>;
            const claim = answer.claims[segment.claim];
            return (
              <mark
                key={index}
                className={`claim ${claim.supported ? "ok" : "bad"}`}
                title={`${CLAIM_LABELS[claim.kind]}: ${claim.note}`}
                onClick={(event) => {
                  if (claim.ids?.length) {
                    event.stopPropagation();
                    onActivate();
                    onSelectRequest(claim.ids[0]);
                  }
                }}
              >
                {segment.text}
              </mark>
            );
          })}
        </p>
      ) : (
        <p className="muted">No explanation was returned.</p>
      )}

      {answer.cited_failure_ids.length > 0 && (
        <div className="answer-meta">
          <span>
            cites as failed:{" "}
            {answer.cited_injected.length > 0 && (
              <span className="good-text">{answer.cited_injected.length} injected</span>
            )}
            {answer.cited_injected.length > 0 && answer.cited_not_injected.length > 0 && ", "}
            {answer.cited_not_injected.length > 0 && (
              <span className="bad-text" title={answer.cited_not_injected.join(", ")}>
                {answer.cited_not_injected.length} not injected
              </span>
            )}
          </span>
        </div>
      )}

      {answer.failure_labels.length > 0 && (
        <div className="label-row">
          {answer.failure_labels.map((label) => (
            <span key={label} className="pill muted">
              {label.replace(/_/g, " ")}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}

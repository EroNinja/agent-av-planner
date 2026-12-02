import { useMemo, useState } from "react";
import type { ExplorerAnswer, ExplorerView } from "../../lib/api";
import { CONDITION_LABELS, FAULT_LABELS } from "../../lib/theme";
import AnswerCard from "./AnswerCard";

interface Props {
  view: ExplorerView;
  activeId: number | null;
  onActivate: (answer: ExplorerAnswer | null) => void;
  onSelectRequest: (requestId: number) => void;
}

/** Every stored answer about this log, filterable by model, condition and outcome. */
export default function AnswersPanel({ view, activeId, onActivate, onSelectRequest }: Props) {
  const [model, setModel] = useState("");
  const [condition, setCondition] = useState("");
  const [onlyProblems, setOnlyProblems] = useState(false);

  const models = useMemo(() => [...new Set(view.answers.map((answer) => answer.model))].sort(), [view.answers]);
  const conditions = useMemo(
    () => [...new Set(view.answers.map((answer) => answer.condition))].sort(),
    [view.answers],
  );

  const shown = view.answers.filter(
    (answer) =>
      (!model || answer.model === model) &&
      (!condition || answer.condition === condition) &&
      (!onlyProblems || answer.correct === false || answer.claims.some((claim) => !claim.supported)),
  );

  const stats = view.answer_stats;

  if (!view.answers.length) {
    return (
      <div className="muted">
        No model has diagnosed this log yet. Run it on the Diagnose tab, or include it in a sweep on the Compare tab.
      </div>
    );
  }

  return (
    <div>
      <div className="answer-stats">
        <span>
          <strong>
            {stats.correct} / {stats.scored}
          </strong>{" "}
          correct
        </span>
        <span>
          <strong>{stats.with_unsupported_claims}</strong> with unsupported claims
        </span>
        <span className="muted">
          {Object.entries(stats.predictions)
            .map(([fault, count]) => `${FAULT_LABELS[fault] ?? fault} ×${count}`)
            .join(" · ")}
        </span>
      </div>

      <div className="row" style={{ gap: 8, margin: "10px 0" }}>
        <select value={model} onChange={(event) => setModel(event.target.value)} style={{ width: 180 }}>
          <option value="">every model</option>
          {models.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <select value={condition} onChange={(event) => setCondition(event.target.value)} style={{ width: 200 }}>
          <option value="">every condition</option>
          {conditions.map((name) => (
            <option key={name} value={name}>
              {CONDITION_LABELS[name] ?? name}
            </option>
          ))}
        </select>
        <label className="toggle">
          <input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} />
          only wrong or unsupported
        </label>
        {activeId !== null && (
          <button style={{ marginLeft: "auto" }} onClick={() => onActivate(null)}>
            Clear highlight
          </button>
        )}
      </div>

      <div className="answer-list">
        {shown.map((answer) => (
          <AnswerCard
            key={answer.id}
            answer={answer}
            trueFault={view.true_fault}
            active={answer.id === activeId}
            onActivate={() => onActivate(answer.id === activeId ? null : answer)}
            onSelectRequest={onSelectRequest}
          />
        ))}
        {!shown.length && <div className="muted">No answers match these filters.</div>}
      </div>
    </div>
  );
}

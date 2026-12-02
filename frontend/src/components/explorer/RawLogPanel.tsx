import { useEffect, useMemo, useRef, useState } from "react";
import type { Timeline } from "../../lib/api";
import { ROLE_COLORS, ROLE_LABELS } from "../../lib/theme";

interface Props {
  text: string;
  timeline: Timeline;
  selected: number | null;
  onSelect: (requestId: number | null) => void;
}

type LineFilter = "all" | "errors" | "requests";

/**
 * The log exactly as the model saw it, one line per row. Each request line is
 * tagged with its ground-truth role, and selecting a request anywhere on the
 * page scrolls its line into view here.
 */
export default function RawLogPanel({ text, timeline, selected, onSelect }: Props) {
  const [filter, setFilter] = useState<LineFilter>("all");
  const container = useRef<HTMLDivElement>(null);

  const byLine = useMemo(() => new Map(timeline.requests.map((request) => [request.line, request])), [timeline]);
  const lines = useMemo(() => text.split("\n").map((content, index) => ({ number: index + 1, content })), [text]);

  const shown = lines.filter(({ number, content }) => {
    if (!content.trim()) return false;
    const request = byLine.get(number);
    if (filter === "requests") return Boolean(request);
    if (filter === "errors") return request?.status === "error";
    return true;
  });

  useEffect(() => {
    if (selected === null || !container.current) return;
    const row = container.current.querySelector<HTMLElement>(`[data-request="${selected}"]`);
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  return (
    <div>
      <div className="row" style={{ gap: 8, marginBottom: 8 }}>
        {(
          [
            ["all", "every line"],
            ["requests", "requests only"],
            ["errors", "errors only"],
          ] as const
        ).map(([value, label]) => (
          <label className="toggle" key={value}>
            <input type="radio" name="log-filter" checked={filter === value} onChange={() => setFilter(value)} />
            {label}
          </label>
        ))}
        <span className="muted" style={{ marginLeft: "auto", fontSize: 12 }}>
          {shown.length} of {lines.filter((line) => line.content.trim()).length} lines
          {timeline.unparsed_lines ? `, ${timeline.unparsed_lines} unparsed` : ""}
        </span>
      </div>

      <div className="raw-log" ref={container}>
        {shown.map(({ number, content }) => {
          const request = byLine.get(number);
          const isSelected = request !== undefined && request.request_id === selected;
          return (
            <div
              key={number}
              className={`raw-line${request ? " request" : " warning"}${isSelected ? " selected" : ""}`}
              data-request={request?.request_id}
              onClick={() => request && onSelect(isSelected ? null : request.request_id)}
              style={
                request && request.role !== "ok"
                  ? { borderLeftColor: ROLE_COLORS[request.role] }
                  : undefined
              }
              title={request ? ROLE_LABELS[request.role] : "not a request line"}
            >
              <span className="line-no">{number}</span>
              <span className="line-text">{content}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

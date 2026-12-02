import { useMemo, useState } from "react";
import type { LogInfo } from "../../lib/api";
import { FAULT_COLORS, FAULT_LABELS } from "../../lib/theme";

interface Props {
  logs: LogInfo[];
  selected: string | null;
  onSelect: (name: string) => void;
}

type NoiseFilter = "all" | "clean" | "noisy";

/** Choose a log, narrowed by fault, noise and name, with previous/next stepping. */
export default function LogPicker({ logs, selected, onSelect }: Props) {
  const [fault, setFault] = useState("");
  const [noise, setNoise] = useState<NoiseFilter>("all");
  const [query, setQuery] = useState("");

  const faults = useMemo(() => [...new Set(logs.map((log) => log.true_fault))].sort(), [logs]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return logs.filter(
      (log) =>
        (!fault || log.true_fault === fault) &&
        (noise === "all" || (noise === "noisy") === log.noise) &&
        (!needle || log.name.toLowerCase().includes(needle)),
    );
  }, [logs, fault, noise, query]);

  const index = visible.findIndex((log) => log.name === selected);

  function step(delta: number) {
    if (!visible.length) return;
    const next = index === -1 ? 0 : (index + delta + visible.length) % visible.length;
    onSelect(visible[next].name);
  }

  return (
    <div className="log-picker">
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <select value={fault} onChange={(event) => setFault(event.target.value)} style={{ width: 160 }}>
          <option value="">every fault</option>
          {faults.map((name) => (
            <option key={name} value={name}>
              {FAULT_LABELS[name] ?? name}
            </option>
          ))}
        </select>
        <select
          value={noise}
          onChange={(event) => setNoise(event.target.value as NoiseFilter)}
          style={{ width: 120 }}
        >
          <option value="all">clean + noisy</option>
          <option value="clean">clean only</option>
          <option value="noisy">noisy only</option>
        </select>
        <input
          type="search"
          placeholder="filter by name"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ flex: "1 1 160px", minWidth: 120 }}
        />
        <button onClick={() => step(-1)} disabled={!visible.length} title="Previous log">
          ←
        </button>
        <button onClick={() => step(1)} disabled={!visible.length} title="Next log">
          →
        </button>
        <span className="muted" style={{ fontSize: 12 }}>
          {index === -1 ? visible.length : `${index + 1} / ${visible.length}`}
        </span>
      </div>

      <div className="log-picker-list" role="listbox" aria-label="Logs">
        {visible.map((log) => (
          <button
            key={log.name}
            role="option"
            aria-selected={log.name === selected}
            className={`log-chip${log.name === selected ? " active" : ""}`}
            onClick={() => onSelect(log.name)}
            title={`${FAULT_LABELS[log.true_fault] ?? log.true_fault}, ${log.request_count} requests${log.noise ? ", noisy" : ""}`}
          >
            <span className="dot" style={{ background: FAULT_COLORS[log.true_fault] ?? "var(--text-muted)" }} />
            <span className="mono">{log.name}</span>
          </button>
        ))}
        {!visible.length && <span className="muted">No logs match. Generate some on the Diagnose tab.</span>}
      </div>
    </div>
  );
}

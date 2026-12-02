import { useEffect, useState } from "react";
import { api, type ExplorerAnswer, type ExplorerView as View, type LogInfo } from "../lib/api";
import { FAULT_COLORS, FAULT_LABELS } from "../lib/theme";
import AnswersPanel from "./explorer/AnswersPanel";
import LogPicker from "./explorer/LogPicker";
import RawLogPanel from "./explorer/RawLogPanel";
import RequestDetail from "./explorer/RequestDetail";
import RequestTimeline from "./explorer/RequestTimeline";
import SummaryPanel from "./explorer/SummaryPanel";

interface Props {
  logs: LogInfo[];
}

/**
 * One log, request by request: where the fault really was, what the parser
 * made of it, and what every model said about it, claim by claim.
 */
export default function ExplorerView({ logs }: Props) {
  const [name, setName] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [active, setActive] = useState<ExplorerAnswer | null>(null);

  useEffect(() => {
    if (!name && logs.length) setName(logs.find((log) => log.noise)?.name ?? logs[0].name);
  }, [logs, name]);

  useEffect(() => {
    if (!name) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelected(null);
    setActive(null);
    Promise.all([api.explorer(name), api.log(name)])
      .then(([explorer, detail]) => {
        if (cancelled) return;
        setView(explorer);
        setText(detail.text);
      })
      .catch((exc) => !cancelled && setError(String(exc)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [name]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!view || (event.target as HTMLElement)?.closest("input, select, textarea")) return;
      const ids = view.timeline.requests.map((request) => request.request_id);
      if (event.key === "Escape") {
        setSelected(null);
        setActive(null);
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const position = selected === null ? -1 : ids.indexOf(selected);
        const next = event.key === "ArrowRight" ? Math.min(ids.length - 1, position + 1) : Math.max(0, position - 1);
        if (ids.length) setSelected(ids[next]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, selected]);

  const timeline = view?.timeline;

  return (
    <div className="explorer">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>Log explorer</h3>
            <p>
              Pick a log to see where the fault really was, what the parser summarised and how each model's
              explanation holds up against the log. Arrow keys step through requests.
            </p>
          </div>
        </div>
        <LogPicker logs={logs} selected={name} onSelect={setName} />
      </div>

      {error && <div className="banner err">{error}</div>}
      {loading && !view && <div className="muted">Loading…</div>}

      {view && timeline && (
        <>
          <div className="card">
            <div className="card-head">
              <div>
                <h3 className="mono">{view.name}</h3>
                <p>
                  <span className="dot" style={{ background: FAULT_COLORS[view.true_fault] }} />{" "}
                  {FAULT_LABELS[view.true_fault] ?? view.true_fault} · {view.request_count} requests ·{" "}
                  {view.noise ? "noisy" : "clean"}
                  {timeline.injected_request_ids.length > 0 &&
                    ` · fault on ${timeline.injected_request_ids.length} requests`}
                  {timeline.red_herring_request_ids.length > 0 &&
                    ` · red herrings on ${timeline.red_herring_request_ids.join(", ")}`}
                </p>
              </div>
              {loading && <span className="muted">refreshing…</span>}
            </div>
            <RequestTimeline
              timeline={timeline}
              selected={selected}
              onSelect={setSelected}
              cited={active?.cited_failure_ids}
            />
            {selected !== null && (
              <RequestDetail
                timeline={timeline}
                requestId={selected}
                answers={view.answers}
                onClose={() => setSelected(null)}
                onStep={setSelected}
              />
            )}
          </div>

          <div className="cols two explorer-cols">
            <div className="card">
              <div className="card-head">
                <div>
                  <h3>Raw log</h3>
                  <p>What Baseline A sees.</p>
                </div>
              </div>
              <RawLogPanel text={text} timeline={timeline} selected={selected} onSelect={setSelected} />
            </div>
            <div className="card">
              <div className="card-head">
                <div>
                  <h3>Parser summary</h3>
                  <p>What the pipeline's model sees instead.</p>
                </div>
              </div>
              <SummaryPanel
                summary={view.summary}
                healthyBand={timeline.latency.healthy_band}
                onSelect={setSelected}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h3>What the models said</h3>
                <p>
                  Claims are underlined green when the log backs them up and red when it does not. Select an
                  answer to outline the requests it cites on the timeline.
                </p>
              </div>
            </div>
            <AnswersPanel
              view={view}
              activeId={active?.id ?? null}
              onActivate={setActive}
              onSelectRequest={setSelected}
            />
          </div>
        </>
      )}
    </div>
  );
}

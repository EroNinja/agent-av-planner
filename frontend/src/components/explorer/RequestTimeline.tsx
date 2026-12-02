import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Timeline, TimelineRequest } from "../../lib/api";
import { ROLE_COLORS, ROLE_LABELS } from "../../lib/theme";

interface Props {
  timeline: Timeline;
  selected: number | null;
  onSelect: (requestId: number | null) => void;
  /** Request ids the active answer cites as failed, outlined on the chart. */
  cited?: number[];
}

const AXIS = { fill: "var(--text-muted)", fontSize: 11 };

function TooltipBody({ active, payload }: { active?: boolean; payload?: { payload: TimelineRequest }[] }) {
  if (!active || !payload?.length) return null;
  const request = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="mono">request {request.request_id}</div>
      <div>
        <span className="dot" style={{ background: ROLE_COLORS[request.role] }} /> {ROLE_LABELS[request.role]}
      </div>
      <div>{request.latency_ms === null ? "no latency" : `${request.latency_ms.toFixed(1)} ms`}</div>
      {request.error_type && <div className="mono">{request.error_type}</div>}
      {request.message && <div className="muted">{request.message}</div>}
      {request.t_ms !== null && <div className="muted">+{(request.t_ms / 1000).toFixed(2)} s</div>}
    </div>
  );
}

/**
 * Latency per request, coloured by what the request was in the ground truth,
 * over the healthy latency band and the injected window. Below it, a strip of
 * one cell per request shows the failure pattern on its own: a burst reads as
 * one solid block, a spread-out fault as evenly spaced cells.
 */
export default function RequestTimeline({ timeline, selected, onSelect, cited = [] }: Props) {
  const { requests, latency } = timeline;
  const citedSet = new Set(cited);
  const [low, high] = latency.healthy_band;
  const peak = Math.max(high * 1.2, ...requests.map((request) => request.latency_ms ?? 0));

  if (!requests.length) {
    return <div className="muted">No requests could be parsed from this log.</div>;
  }

  return (
    <div>
      <div style={{ width: "100%", height: 240 }}>
        <ResponsiveContainer>
          <BarChart
            data={requests}
            margin={{ top: 8, right: 8, bottom: 0, left: -12 }}
            onClick={(state) => {
              const index = state?.activeTooltipIndex;
              if (index === undefined || index === null) return;
              const request = requests[Number(index)];
              if (request) onSelect(request.request_id === selected ? null : request.request_id);
            }}
          >
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            {timeline.injected_blocks.map(([start, end]) => (
              <ReferenceArea
                key={`inj-${start}`}
                x1={start}
                x2={end}
                fill={ROLE_COLORS.injected}
                fillOpacity={0.08}
                ifOverflow="extendDomain"
              />
            ))}
            <ReferenceArea y1={low} y2={high} fill="var(--good)" fillOpacity={0.07} ifOverflow="extendDomain" />
            <XAxis dataKey="request_id" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              domain={[0, Math.ceil(peak / 50) * 50]}
              unit=" ms"
              width={64}
            />
            <Tooltip content={<TooltipBody />} cursor={{ fill: "var(--border)" }} />
            <Bar dataKey="latency_ms" isAnimationActive={false} radius={[2, 2, 0, 0]}>
              {requests.map((request) => {
                const isSelected = request.request_id === selected;
                const isCited = citedSet.has(request.request_id);
                return (
                  <Cell
                    key={request.request_id}
                    cursor="pointer"
                    fill={ROLE_COLORS[request.role]}
                    fillOpacity={selected === null || isSelected ? 0.9 : 0.35}
                    stroke={isSelected ? "var(--text-primary)" : isCited ? "var(--text-primary)" : "none"}
                    strokeWidth={isSelected ? 2 : isCited ? 1.5 : 0}
                    strokeDasharray={isCited && !isSelected ? "3 2" : undefined}
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="failure-strip" role="list" aria-label="Request outcomes in order">
        {requests.map((request) => (
          <button
            key={request.request_id}
            role="listitem"
            className={`strip-cell${request.request_id === selected ? " selected" : ""}${
              citedSet.has(request.request_id) ? " cited" : ""
            }`}
            style={{
              background: request.status === "error" ? ROLE_COLORS[request.role] : "var(--surface-2)",
            }}
            title={`request ${request.request_id}: ${ROLE_LABELS[request.role]}`}
            onClick={() => onSelect(request.request_id === selected ? null : request.request_id)}
          />
        ))}
      </div>

      <div className="legend">
        {(["injected", "red_herring", "error", "ok"] as const).map((role) => (
          <span key={role}>
            <span className="dot" style={{ background: ROLE_COLORS[role] }} />
            {ROLE_LABELS[role]}
          </span>
        ))}
        <span>
          <span className="swatch" style={{ background: "var(--good)", opacity: 0.25 }} />
          healthy {low}-{high} ms
        </span>
        {cited.length > 0 && (
          <span>
            <span className="swatch dashed" />
            cited by the selected answer
          </span>
        )}
      </div>
    </div>
  );
}

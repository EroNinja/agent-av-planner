export type FaultType = "dependency_down" | "slow_query" | "pool_exhausted" | "no_fault";
export type Condition = "single_agent" | "pipeline" | "pipeline_no_spacing" | "tool_agent";

export interface ProviderInfo {
  provider: string;
  label: string;
  available: boolean;
  env_key: string | null;
  default_model: string;
  models: string[];
  comparable: boolean;
  note: string;
}

export interface KeyEntry {
  id: string;
  label: string;
  masked: string;
  active: boolean;
}

export interface KeyProvider {
  provider: string;
  label: string;
  keys: KeyEntry[];
}

export interface LogInfo {
  name: string;
  true_fault: FaultType;
  noise: boolean;
  request_count: number;
}

export interface LogDetail extends LogInfo {
  text: string;
  meta: Record<string, unknown>;
}

export interface LogSummary {
  total_requests: number;
  ok_count: number;
  error_count: number;
  error_type_counts: Record<string, number>;
  error_request_ids: number[];
  sample_error_messages: string[];
  latency_ms_mean: number;
  latency_ms_max: number;
  latency_ms_p90: number;
  error_id_spacing: { gaps: number[]; mean_gap: number | null; max_contiguous_run: number };
  warning_count: number;
  sample_warnings: string[];
  unparsed_lines: number;
}

export type RequestRole = "injected" | "red_herring" | "error" | "ok";

export interface TimelineRequest {
  request_id: number;
  line: number;
  t_ms: number | null;
  latency_ms: number | null;
  status: string;
  error_type: string | null;
  message: string | null;
  role: RequestRole;
}

export interface TimelineWarning {
  line: number;
  t_ms: number | null;
  component: string | null;
  message: string | null;
  after_request: number | null;
}

export interface Timeline {
  requests: TimelineRequest[];
  warnings: TimelineWarning[];
  unparsed_lines: number;
  fault_type: string | null;
  injected_request_ids: number[];
  red_herring_request_ids: number[];
  failing_request_ids: number[];
  failure_blocks: [number, number][];
  injected_blocks: [number, number][];
  latency: { mean: number | null; min: number | null; max: number | null; healthy_band: [number, number] };
  duration_ms: number | null;
}

export interface Claim {
  kind: "error_type" | "request_ids" | "latency";
  start: number;
  end: number;
  text: string;
  supported: boolean;
  note: string;
  ids?: number[];
  says_success?: boolean;
  value?: number;
}

export interface Segment {
  text: string;
  claim?: number;
}

export interface ExplorerAnswer {
  id: number;
  created_at: string | null;
  sweep_id: string | null;
  condition: Condition;
  provider: string;
  model: string;
  predicted_fault: string | null;
  correct: boolean | null;
  confidence: number | null;
  malformed: boolean;
  api_error: boolean;
  truncated: boolean;
  evidence_score: number | null;
  failure_labels: string[];
  explanation: string;
  claims: Claim[];
  segments: Segment[];
  cited_failure_ids: number[];
  cited_injected: number[];
  cited_not_injected: number[];
  tokens: { input: number; output: number };
  latency_ms: number | null;
}

export interface ExplorerView extends LogInfo {
  timeline: Timeline;
  summary: LogSummary & {
    dominant_error_type: string | null;
    isolated_errors: { error_type: string; request_ids: number[] }[];
    only_isolated_errors: boolean;
  };
  answers: ExplorerAnswer[];
  answer_stats: {
    total: number;
    correct: number;
    scored: number;
    with_unsupported_claims: number;
    predictions: Record<string, number>;
  };
}

export interface EvidenceReport {
  claims_checked: number;
  claims_supported: number;
  score: number | null;
  unsupported: string[];
  // Absent on runs stored before error-count checking existed.
  count_claims_checked?: number;
  count_claims_supported?: number;
  count_unsupported?: string[];
}

export interface DiagnosisResult {
  condition: Condition;
  provider: string;
  model: string;
  predicted_fault: FaultType | null;
  explanation: string;
  confidence: number | null;
  remediation: string;
  ranked_alternatives: { fault_type: string; confidence: number }[];
  agent_call_log: string[];
  llm_call_count: number;
  malformed: boolean;
  api_error: boolean;
  parse_error: string | null;
  input_tokens: number;
  output_tokens: number;
  llm_latency_ms: number;
  total_latency_ms: number;
  log_summary: LogSummary | null;
  evidence: EvidenceReport | null;
}

export interface RecoveryResult {
  action: string | null;
  target: string | null;
  valid: boolean;
  healthy_after: boolean;
  reason: string;
}

export interface TraceEvent {
  type: "run_start" | "step_start" | "step_done" | "result" | "error";
  agent?: string;
  kind?: "deterministic" | "llm" | "tool";
  output?: Record<string, unknown>;
  input_preview?: string;
  result?: DiagnosisResult;
  run_id?: number;
  true_fault?: FaultType;
  correct?: boolean;
  recovery_result?: RecoveryResult | null;
  message?: string;
  condition?: Condition;
  label?: string;
  provider?: string;
  model?: string;
}

export interface SweepEvent {
  type: string;
  sweep_id?: string;
  arm?: string;
  total?: number;
  completed?: number;
  log_name?: string;
  true_fault?: FaultType;
  condition?: Condition;
  predicted_fault?: FaultType | null;
  correct?: boolean;
  confidence?: number | null;
  malformed?: boolean;
  api_error?: boolean;
  error?: string;
  message?: string;
}

export interface ArmStats {
  provider: string;
  model: string;
  condition: Condition;
  n: number;
  n_failed: number;
  n_correct: number;
  accuracy: number;
  strict_accuracy: number;
  mean_confidence: number | null;
  malformed_rate: number;
  mean_evidence_score: number | null;
  input_tokens: number;
  output_tokens: number;
  mean_latency_ms: number;
}

export interface FaultStats {
  provider: string;
  model: string;
  condition: Condition;
  true_fault: FaultType;
  n: number;
  accuracy: number;
  mean_confidence: number | null;
}

export interface DeltaRow {
  provider: string;
  model: string;
  single_agent_accuracy: number;
  pipeline_accuracy: number;
  delta: number;
  strict_delta: number;
  n_per_condition: number;
}

export interface RateStat {
  k: number;
  n: number;
  rate: number | null;
  ci95: [number, number] | null;
}

export interface CountStat extends RateStat {
  runs_scored: number;
  runs_with_wrong_count: number;
}

export type ReportFormat = "markdown" | "csv" | "latex";

export interface VariantInfo {
  hint: boolean;
  latency_range: boolean;
  key: string;
  label: string;
}

export interface FactorInfo {
  name: string;
  levels: { value: boolean; label: string }[];
  default: boolean;
}

export interface ExperimentSweep {
  sweep_id: string;
  position: number;
  variant_key: string;
  variant: VariantInfo;
  n_runs: number;
  accuracy: number | null;
}

export interface ChangedAnswer {
  log_name: string;
  true_fault: string;
  predicted_a: string | null;
  predicted_b: string | null;
  correct_a: boolean;
  correct_b: boolean;
}

export interface ComparisonGroup {
  provider: string;
  model: string;
  condition: Condition;
  n_pairs: number;
  accuracy_a: RateStat;
  accuracy_b: RateStat;
  delta: number | null;
  only_a: number;
  only_b: number;
  p: number;
  false_alarms_a: RateStat;
  false_alarms_b: RateStat;
  malformed_a: number;
  malformed_b: number;
  evidence_a: number | null;
  evidence_b: number | null;
  tokens_in_a: number | null;
  tokens_in_b: number | null;
  changed: ChangedAnswer[];
}

export interface SweepComparison {
  sweep_a: string;
  sweep_b: string;
  n_runs_a: number;
  n_runs_b: number;
  n_shared: number;
  only_in_a: number;
  only_in_b: number;
  groups: ComparisonGroup[];
}

export interface ExperimentRecord {
  id: string;
  name: string;
  created_at: string;
  finished_at: string | null;
  status: "running" | "done" | "failed" | "stopped";
  spec: Record<string, unknown>;
  sweeps: ExperimentSweep[];
}

export interface ExperimentDetail extends ExperimentRecord {
  baseline_sweep: string | null;
  comparisons: (SweepComparison & { sweep_id: string; variant: VariantInfo })[];
}

export interface SweepInfo {
  sweep_id: string;
  started_at: string;
  n_runs: number;
  n_arms: number;
  accuracy: number | null;
}

export interface ExperimentEvent {
  type: string;
  experiment_id?: string;
  variant_key?: string;
  position?: number;
  variant?: VariantInfo;
  sweep_id?: string;
  experiment_completed?: number;
  experiment_total?: number;
  log_name?: string;
  condition?: string;
  predicted_fault?: string | null;
  correct?: boolean;
  api_error?: boolean;
  arm?: string;
  error?: string;
  message?: string;
}

export interface ClassStat {
  support: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
}

/** Rows are true faults, columns predicted ones (plus `unparsed`). */
export interface ConfusionMatrix {
  rows: string[];
  columns: string[];
  counts: Record<string, Record<string, number>>;
  per_class: Record<string, ClassStat>;
  macro_f1: number | null;
}

export interface ConditionAnalysis {
  accuracy: RateStat;
  // Absent from servers older than the confusion matrix.
  confusion?: ConfusionMatrix;
  strict: RateStat;
  meets_proposal: RateStat;
  grounded: RateStat;
  // Absent from servers older than count checking.
  counts?: CountStat;
  recovery: RateStat;
  invalid_after_correct: number;
  failure_labels: Record<string, number>;
  malformed: number;
  brier: number | null;
  ece: number | null;
  mean_input_tokens: number | null;
  mean_output_tokens: number | null;
}

export interface PairedStat {
  only_single: number;
  only_pipeline: number;
  p: number;
}

export interface OtherCondition {
  summary: ConditionAnalysis & { mean_llm_calls: number | null };
  n_pairs: number;
  vs_single: PairedStat;
}

export interface RealLogPreview {
  redactions: Record<string, number>;
  summary: { total_lines: number; error_lines: number; line_formats: Record<string, number> };
  sample: string[];
}

export interface RealLogResult {
  error?: string;
  needs_human?: boolean;
  hypotheses?: {
    label: string;
    cause: string;
    confidence: number | null;
    evidence: { quote: string; found_in_log: boolean }[];
  }[];
  next_checks?: string[];
}

export interface AnalysisArm {
  others: Record<string, OtherCondition>;
  provider: string;
  model: string;
  request_count: number | null;
  n_pairs: number;
  single_agent: ConditionAnalysis;
  pipeline: ConditionAnalysis;
  paired: { correct: PairedStat; meets_proposal: PairedStat; grounded: PairedStat; recovery_valid: PairedStat };
}

export interface StatsResponse {
  sweep_id: string | null;
  pooled: boolean;
  by_arm: ArmStats[];
  by_fault: FaultStats[];
  false_positive_rate: Record<string, number>;
  deltas: DeltaRow[];
}

export interface RunRow {
  id: number;
  created_at: string;
  sweep_id: string | null;
  log_name: string;
  true_fault: FaultType;
  noise: number;
  condition: Condition;
  provider: string;
  model: string;
  predicted_fault: FaultType | null;
  correct: number | null;
  confidence: number | null;
  malformed: number;
  api_error: number;
  evidence_score: number | null;
  evidence_checked: number | null;
  input_tokens: number;
  output_tokens: number;
  llm_latency_ms: number;
  explanation: string | null;
  remediation: string | null;
  recovery_action: string | null;
  recovery_target: string | null;
  recovery_valid: number | null;
  failure_labels: string | null;
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  providers: (live = false) =>
    json<{ providers: ProviderInfo[] }>(`/api/providers?live=${live}`),
  taxonomy: () => json<any>("/api/taxonomy"),
  logs: () => json<{ logs: LogInfo[] }>("/api/logs"),
  log: (name: string) => json<LogDetail>(`/api/logs/${encodeURIComponent(name)}`),
  generate: (body: Record<string, unknown>) =>
    json<{ generated: LogInfo[] }>("/api/logs/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  startSweep: (body: Record<string, unknown>) =>
    json<{ sweep_id: string; total: number; arms: string[]; conditions: string[] }>("/api/sweep", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  stats: (sweepId?: string, pooled = false) =>
    json<StatsResponse>(`/api/stats?pooled=${pooled}${sweepId ? `&sweep_id=${sweepId}` : ""}`),
  runs: (params: Record<string, string | number | undefined> = {}) => {
    const query = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== "")
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join("&");
    return json<{ runs: RunRow[] }>(`/api/runs${query ? `?${query}` : ""}`);
  },
  sweeps: () => json<{ sweeps: any[] }>("/api/sweeps"),
  analysis: (sweepId?: string) =>
    json<{ sweep_ids: string[]; arms: AnalysisArm[] }>(
      `/api/analysis${sweepId ? `?sweep_ids=${sweepId}` : ""}`,
    ),
  experimentFactors: () => json<{ max_variants: number; factors: FactorInfo[] }>("/api/experiments/factors"),
  startExperiment: (body: Record<string, unknown>) =>
    json<{ experiment_id: string; total: number; n_logs: number; variants: VariantInfo[] }>("/api/experiments", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  experiments: () => json<{ experiments: ExperimentRecord[] }>("/api/experiments"),
  experiment: (id: string) => json<ExperimentDetail>(`/api/experiments/${encodeURIComponent(id)}`),
  compare: (a: string, b: string) =>
    json<SweepComparison>(`/api/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  sweepList: () => json<{ sweeps: SweepInfo[] }>("/api/sweeps"),
  explorer: (name: string, runs = 50) =>
    json<ExplorerView>(`/api/explorer/${encodeURIComponent(name)}?runs=${runs}`),
  /** The report table as text, or the URL that downloads it. */
  reportUrl: (sweepId: string | null, format: ReportFormat = "markdown") =>
    `/api/report?format=${format}${sweepId ? `&sweep_ids=${sweepId}` : ""}`,
  report: async (sweepId: string | null, format: ReportFormat = "markdown") => {
    const response = await fetch(api.reportUrl(sweepId, format));
    if (!response.ok) throw new Error(`report failed: ${response.status}`);
    return response.text();
  },
  realLogPreview: (text: string) =>
    json<RealLogPreview>("/api/real-log/preview", { method: "POST", body: JSON.stringify({ text }) }),
  realLogDiagnose: (text: string, provider: string, model: string) =>
    json<RealLogResult>("/api/real-log/diagnose", {
      method: "POST",
      body: JSON.stringify({ text, provider, model }),
    }),
  keys: () => json<{ providers: KeyProvider[] }>("/api/keys"),
  addKey: (body: { provider: string; label: string; value: string; activate: boolean }) =>
    json<{ providers: KeyProvider[] }>("/api/keys", { method: "POST", body: JSON.stringify(body) }),
  activateKey: (provider: string, id: string) =>
    json<{ providers: KeyProvider[] }>(`/api/keys/${provider}/${id}/activate`, { method: "POST" }),
  removeKey: (provider: string, id: string) =>
    json<{ providers: KeyProvider[] }>(`/api/keys/${provider}/${id}`, { method: "DELETE" }),
  testKey: (provider: string, id: string) =>
    json<{ ok: boolean; message: string }>(`/api/keys/${provider}/${id}/test`, { method: "POST" }),
};

/** Read a text/event-stream response, invoking `onEvent` per `data:` frame. */
export async function streamSSE<T>(
  url: string,
  init: RequestInit,
  onEvent: (event: T) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(url, {
    ...init,
    signal,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    throw new Error(`${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  if (!response.body) throw new Error("this browser cannot read a streaming response");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of frame.split("\n")) {
        if (line.startsWith("data: ")) {
          try {
            onEvent(JSON.parse(line.slice(6)) as T);
          } catch {
            /* a partial frame is not fatal; the next read completes it */
          }
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
}

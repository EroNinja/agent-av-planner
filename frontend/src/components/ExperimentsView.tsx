import { useCallback, useEffect, useState } from "react";
import { api, type ExperimentDetail, type ExperimentRecord, type LogInfo, type ProviderInfo } from "../lib/api";
import ExperimentBuilder from "./experiments/ExperimentBuilder";
import ExperimentList from "./experiments/ExperimentList";
import ExperimentResults from "./experiments/ExperimentResults";
import SweepCompare from "./experiments/SweepCompare";

interface Props {
  providers: ProviderInfo[];
  logs: LogInfo[];
}

/**
 * Prompt experiments: run the same logs under every combination of prompt
 * variants, then see whether each change helped, log by log. Any two sweeps
 * can also be compared directly at the bottom of the page.
 */
export default function ExperimentsView({ providers, logs }: Props) {
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ExperimentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const response = await api.experiments();
      setExperiments(response.experiments);
      setSelected((current) => current ?? response.experiments[0]?.id ?? null);
    } catch (exc) {
      setError(String(exc));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    api
      .experiment(selected)
      .then((response) => !cancelled && setDetail(response))
      .catch((exc) => !cancelled && setError(String(exc)));
    return () => {
      cancelled = true;
    };
  }, [selected, refreshKey]);

  function finished(experimentId: string) {
    setSelected(experimentId);
    setRefreshKey((key) => key + 1);
    refresh();
  }

  return (
    <div className="experiments">
      {error && <div className="banner err">{error}</div>}

      <div className="cols two experiments-cols">
        <div className="card">
          <div className="card-head">
            <div>
              <h3>New experiment</h3>
              <p>Each variant runs as its own sweep over the same logs, so they can be compared pair by pair.</p>
            </div>
          </div>
          <ExperimentBuilder providers={providers} logs={logs} onFinished={finished} />
        </div>

        <div>
          <div className="card">
            <div className="card-head">
              <div>
                <h3>Experiments</h3>
                <p>Accuracy per variant, with the change from the baseline.</p>
              </div>
              <button onClick={refresh}>Refresh</button>
            </div>
            <ExperimentList experiments={experiments} selected={selected} onSelect={setSelected} />
          </div>

          {detail && (
            <div className="card">
              <div className="card-head">
                <div>
                  <h3>{detail.name}</h3>
                  <p>
                    Each variant against the baseline. p is an exact McNemar test on the logs where exactly one side
                    was right; below 0.05 is highlighted.
                  </p>
                </div>
              </div>
              <ExperimentResults experiment={detail} />
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>Compare any two sweeps</h3>
            <p>
              Pairs the runs both sweeps made on the same log, model and condition. Useful across log lengths, or for
              sweeps run before experiments existed.
            </p>
          </div>
        </div>
        <SweepCompare refreshKey={refreshKey} />
      </div>
    </div>
  );
}

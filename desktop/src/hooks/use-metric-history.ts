import { useEffect } from "react";
import { useStore } from "zustand";

import { DEFAULT_HISTORY_DURATION_MS, retainMetricSamples, summarizeMetricHistory } from "@/lib/metric-history";
import { isMonitoringTimestamp } from "@/lib/monitoring";
import { metricHistoryStore, type Metric } from "@/stores/metric-history.store";

export function useMetricHistory(metric: Metric, value: number | null, sampledAt: number | null, now: number) {
  const series = useStore(metricHistoryStore, (state) => state[metric]);

  useEffect(() => {
    if (isMonitoringTimestamp(sampledAt)) {
      metricHistoryStore.getState().record(metric, value, sampledAt, Date.now());
    }
  }, [metric, value, sampledAt]);

  // An IPC update can arrive between display ticks.
  const latest = series.samples[series.samples.length - 1]?.timestamp;
  const displayedAt = latest !== undefined && latest > now && latest <= Date.now() ? latest : now;
  const samples = retainMetricSamples(series.samples, displayedAt, DEFAULT_HISTORY_DURATION_MS);
  return summarizeMetricHistory(samples, series.lastSampleAt, displayedAt, DEFAULT_HISTORY_DURATION_MS);
}

import { useEffect, useState } from "react";

import {
  DEFAULT_HISTORY_DURATION_MS,
  DEFAULT_MAX_HISTORY_SAMPLES,
  recordMetricSample,
  retainMetricSamples,
  summarizeMetricHistory,
  type MetricHistoryOptions,
  type MetricSample,
} from "@/lib/metric-history";

interface HistoryState {
  samples: MetricSample[];
  lastSampleAt: number | null;
  now: number;
}

export function useMetricHistory(
  value: number | null,
  receivedAt: number,
  {
    durationMs = DEFAULT_HISTORY_DURATION_MS,
    maxSamples = DEFAULT_MAX_HISTORY_SAMPLES,
    min = -Infinity,
    max = Infinity,
  }: MetricHistoryOptions = {},
) {
  const [state, setState] = useState<HistoryState>(() => ({
    samples: [],
    lastSampleAt: null,
    now: Date.now(),
  }));

  useEffect(() => {
    if (receivedAt === 0) return;

    const now = Date.now();
    setState((previous) => {
      const samples = recordMetricSample(previous.samples, value, receivedAt, now, {
        durationMs,
        maxSamples,
        min,
        max,
      });

      return {
        samples,
        lastSampleAt: samples[samples.length - 1]?.timestamp ?? previous.lastSampleAt,
        now,
      };
    });
  }, [value, receivedAt, durationMs, maxSamples, min, max]);

  useEffect(() => {
    const advanceWindow = () => {
      const now = Date.now();
      setState((previous) => ({
        samples: retainMetricSamples(previous.samples, now, durationMs),
        lastSampleAt: previous.lastSampleAt,
        now,
      }));
    };

    // Advance the displayed window even when IPC produces no successful receipts.
    const interval = window.setInterval(advanceWindow, 1_000);
    document.addEventListener("visibilitychange", advanceWindow);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", advanceWindow);
    };
  }, [durationMs]);

  return summarizeMetricHistory(state.samples, state.lastSampleAt, state.now, durationMs);
}

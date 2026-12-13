import { createStore } from "zustand/vanilla";
import {
  DEFAULT_HISTORY_DURATION_MS,
  recordMetricSample,
  retainMetricSamples,
  type MetricSample,
} from "../lib/metric-history.ts";

export type Metric = "cpu" | "memory";
type Series = { samples: MetricSample[]; lastSampleAt: number | null };

interface HistoryState {
  cpu: Series;
  memory: Series;
  record: (metric: Metric, value: number | null, sampledAt: number, now: number) => void;
  prune: (now: number) => void;
}

function pruneSeries(series: Series, now: number): Series {
  const samples = retainMetricSamples(series.samples, now, DEFAULT_HISTORY_DURATION_MS);
  // Discard future points after a wall-clock correction. An expired past timestamp
  // remains useful for distinguishing stale history from a never-sampled series.
  const lastSampleAt = series.lastSampleAt !== null && series.lastSampleAt > now
    ? (samples[samples.length - 1]?.timestamp ?? null)
    : series.lastSampleAt;
  return samples === series.samples && lastSampleAt === series.lastSampleAt
    ? series : { samples, lastSampleAt };
}

export function createMetricHistoryStore() {
  return createStore<HistoryState>()((set) => ({
    cpu: { samples: [], lastSampleAt: null },
    memory: { samples: [], lastSampleAt: null },
    record: (metric, value, sampledAt, now) => set((state) => {
      const previous = pruneSeries(state[metric], now);
      const samples = recordMetricSample(previous.samples, value, sampledAt, now, { min: 0, max: 100 });
      if (samples === previous.samples) {
        return previous === state[metric] ? state : { [metric]: previous };
      }
      return {
        [metric]: { samples, lastSampleAt: samples[samples.length - 1]?.timestamp ?? previous.lastSampleAt },
      };
    }),
    prune: (now) => set((state) => {
      const cpu = pruneSeries(state.cpu, now);
      const memory = pruneSeries(state.memory, now);
      return cpu === state.cpu && memory === state.memory ? state : { cpu, memory };
    }),
  }));
}

// One bounded, non-persisted store per app session. Routes only subscribe while mounted.
export const metricHistoryStore = createMetricHistoryStore();

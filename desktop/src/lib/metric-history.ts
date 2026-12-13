import { isMonitoringTimestamp } from "./monitoring.ts";

export const DEFAULT_HISTORY_DURATION_MS = 60_000;
export const DEFAULT_MAX_HISTORY_SAMPLES = 60;

// Overview polls once per second. Two seconds between native samples indicates a gap.
const SAMPLING_GAP_MS = 2_000;

export interface MetricSample {
  timestamp: number;
  value: number;
}

export interface MetricHistoryOptions {
  durationMs?: number;
  maxSamples?: number;
  min?: number;
  max?: number;
}

export function retainMetricSamples(
  samples: MetricSample[],
  now: number,
  durationMs: number,
) {
  const retained = samples.filter(
    ({ timestamp }) => isMonitoringTimestamp(timestamp) && timestamp > now - durationMs && timestamp <= now,
  );
  return retained.length === samples.length ? samples : retained;
}

export function recordMetricSample(
  samples: MetricSample[],
  value: number | null,
  timestamp: number,
  now: number,
  {
    durationMs = DEFAULT_HISTORY_DURATION_MS,
    maxSamples = DEFAULT_MAX_HISTORY_SAMPLES,
    min = -Infinity,
    max = Infinity,
  }: MetricHistoryOptions = {},
) {
  const retained = retainMetricSamples(samples, now, durationMs);
  const latest = retained[retained.length - 1];

  if (
    value === null ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    !isMonitoringTimestamp(timestamp) ||
    timestamp <= now - durationMs ||
    timestamp > now ||
    (latest && timestamp <= latest.timestamp)
  ) {
    return retained;
  }

  const limit = Number.isSafeInteger(maxSamples) && maxSamples > 0
    ? maxSamples
    : DEFAULT_MAX_HISTORY_SAMPLES;
  return [...retained, { timestamp, value }].slice(-limit);
}

export function summarizeMetricHistory(
  samples: MetricSample[],
  lastSampleAt: number | null,
  now: number,
  durationMs: number,
) {
  const points: { timestamp: number; value: number | null }[] = [];
  let hasGap = false;
  let sum = 0;
  let peak: number | null = null;

  for (const sample of samples) {
    const previous = points[points.length - 1];
    if (previous && sample.timestamp - previous.timestamp >= SAMPLING_GAP_MS) {
      // Null breaks the rendered line and is excluded from the samples and statistics.
      points.push({ timestamp: (previous.timestamp + sample.timestamp) / 2, value: null });
      hasGap = true;
    }
    points.push(sample);
    sum += sample.value;
    peak = peak === null ? sample.value : Math.max(peak, sample.value);
  }

  return {
    points,
    sampleCount: samples.length,
    average: samples.length ? sum / samples.length : null,
    peak,
    hasGap,
    isStale: lastSampleAt !== null && now - lastSampleAt >= SAMPLING_GAP_MS,
    durationMs,
    windowStart: now - durationMs,
    windowEnd: now,
  };
}

export type MetricHistory = ReturnType<typeof summarizeMetricHistory>;

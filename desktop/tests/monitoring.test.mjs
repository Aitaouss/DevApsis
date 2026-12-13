import assert from "node:assert/strict";
import test from "node:test";

import { formatBytes } from "../src/lib/format-bytes.ts";
import { recordMetricSample, retainMetricSamples, summarizeMetricHistory } from "../src/lib/metric-history.ts";
import { getMonitoringFreshness, isMonitoringTimestamp, isUnsupportedProcessError, monitoringInterval, monitoringQueryDefaults, monitoringRefreshFailed } from "../src/lib/monitoring.ts";
import { createMetricHistoryStore } from "../src/stores/metric-history.store.ts";

const minute = 60_000;
const now = 1_800_000_000_000;
const bounds = { min: 0, max: 100 };

test("formats bytes in binary units and distinguishes zero from unavailable", () => {
  const formatter = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1024 * 1.5), `${formatter.format(1.5)} KiB`);
  assert.equal(formatBytes(1024 ** 3), `${formatter.format(1)} GiB`);
  for (const invalid of [NaN, Infinity, -1]) assert.equal(formatBytes(invalid), "Unavailable");
});

test("validates samples and preserves legitimate zero", () => {
  for (const invalid of [null, NaN, Infinity, -1, 101]) {
    assert.deepEqual(recordMetricSample([], invalid, now, now, bounds), []);
  }
  for (const timestamp of [NaN, 0, now + 1, now - minute, now - 0.5]) {
    assert.deepEqual(recordMetricSample([], 10, timestamp, now, bounds), []);
  }
  assert.deepEqual(recordMetricSample([], 0, now, now, bounds), [{ timestamp: now, value: 0 }]);
});

test("retains at most 60 samples and expires the lower window boundary", () => {
  let samples = [];
  for (let i = 0; i < 65; i++) {
    samples = recordMetricSample(samples, i, now + i, now + i, bounds);
  }
  assert.equal(samples.length, 60);
  assert.equal(samples[0].value, 5);
  assert.equal(retainMetricSamples(samples, now + minute + 63, minute).length, 1);
  assert.deepEqual(retainMetricSamples(samples, now + minute + 64, minute), []);
});

test("a repeated native timestamp is ignored even after another IPC receipt", () => {
  const source = recordMetricSample([], 40, now, now, bounds);
  assert.strictEqual(recordMetricSample(source, 70, now, now + 1000, bounds), source);
  const next = recordMetricSample(source, 40, now + 1000, now + 1000, bounds);
  assert.equal(next.length, 2);
  assert.deepEqual(next.map(({ value }) => value), [40, 40]);
});

test("marks real sampling gaps and excludes null markers from average and peak", () => {
  const samples = [{ timestamp: now - 4000, value: 0 }, { timestamp: now, value: 80 }];
  const result = summarizeMetricHistory(samples, now, now, minute);
  assert.equal(result.hasGap, true);
  assert.deepEqual(result.points.map(({ value }) => value), [0, null, 80]);
  assert.equal(result.average, 40);
  assert.equal(result.peak, 80);
  assert.equal(result.sampleCount, 2);
  assert.equal(summarizeMetricHistory(samples, now, now + 2000, minute).isStale, true);
  assert.equal(summarizeMetricHistory([], null, now, minute).peak, null);
});

test("route detach retains readings, emits no samples, and prunes on return", () => {
  const store = createMetricHistoryStore();
  let notifications = 0;
  const unsubscribe = store.subscribe(() => notifications++);
  store.getState().record("cpu", 0, now, now);
  store.getState().record("memory", 50, now, now);
  unsubscribe();
  assert.equal(notifications, 2);

  // A returning route only has the originals until it receives another measurement.
  store.getState().prune(now + 5000);
  assert.equal(store.getState().cpu.samples.length, 1);
  store.getState().record("cpu", 0, now, now + 5000);
  assert.equal(store.getState().cpu.samples.length, 1);
  store.getState().record("cpu", 90, now + 5000, now + 5000);
  assert.equal(store.getState().cpu.samples.length, 2);
  assert.equal(summarizeMetricHistory(store.getState().cpu.samples, now + 5000, now + 5000, minute).hasGap, true);

  store.getState().prune(now + minute);
  assert.deepEqual(store.getState().memory.samples, []);
  assert.equal(store.getState().cpu.samples.length, 1);
  assert.equal(notifications, 2);
});

test("wall-clock corrections remove future timestamps and allow a fresh lower timestamp", () => {
  const store = createMetricHistoryStore();
  store.getState().record("cpu", 55, now, now);
  store.getState().prune(now - 1000);
  assert.equal(store.getState().cpu.lastSampleAt, null);
  store.getState().record("cpu", 60, now - 1000, now - 1000);
  assert.equal(store.getState().cpu.samples[0].value, 60);
});

test("freshness follows each collection interval and never substitutes IPC receipt time", () => {
  const state = (overrides) => getMonitoringFreshness({
    sampledAt: now - 2000, now, interval: monitoringInterval.cpu, available: true, ...overrides,
  });
  assert.equal(state({}), "stale");
  assert.equal(state({ interval: monitoringInterval.ports }), "available");
  assert.equal(state({ interval: monitoringInterval.disk, sampledAt: now - 5000 }), "available");
  assert.equal(state({ interval: monitoringInterval.disk, sampledAt: now - 10000 }), "stale");
  assert.equal(state({ failed: true, fetching: true }), "error");
  assert.equal(state({ unsupported: true }), "unsupported");
  assert.equal(state({ available: false, pending: true }), "collecting");
  assert.equal(state({ available: false }), "unavailable");
  assert.equal(state({ sampledAt: null, fetching: true }), "refreshing");
  assert.equal(state({ sampledAt: null }), "available");
  for (const timestamp of [0, NaN, -1, 0.25, null, Infinity, 8_640_000_000_000_001]) {
    assert.equal(isMonitoringTimestamp(timestamp), false);
  }
  assert.deepEqual(Object.values(monitoringInterval), [1000, 1000, 5000, 3000, 5000]);
  assert.equal(monitoringQueryDefaults.refetchIntervalInBackground, false);
  assert.equal(monitoringQueryDefaults.retry, 1);
  assert.equal(monitoringRefreshFailed(true, false, 1), true);
  assert.equal(monitoringRefreshFailed(false, false, 1), false);
});

test("distinguishes unsupported process discovery from retryable IPC failures", () => {
  assert.equal(isUnsupportedProcessError("Process discovery is unavailable on this platform"), true);
  assert.equal(isUnsupportedProcessError("Process collection task did not complete"), false);
  assert.equal(isUnsupportedProcessError(null), false);
});

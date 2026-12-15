import test from "node:test";
import assert from "node:assert/strict";
import { projectScanState } from "../src/pages/projects/project-scan-state.ts";

const idle = { isError: false, isFetching: false };
const complete = {
  technologies: [{ name: "Rust", confidence: "confirmed" }],
  frameworks: [{ name: "Tauri", confidence: "confirmed" }],
  packageManagers: [{ name: "Cargo", confidence: "confirmed" }],
  unavailable: false,
  incompleteReasons: [],
};

test("completed project scans keep data available while omitting the collapsed success label", () => {
  const collapsed = projectScanState(true, complete, idle, false);
  const expanded = projectScanState(true, complete, idle, true);
  assert.equal(collapsed.phase, "complete");
  assert.equal(collapsed.showSummaryStatus, false);
  assert.equal(expanded.phase, "complete");
  assert.equal(expanded.showSummaryStatus, false);
  assert.equal(collapsed.data, expanded.data);
});

test("collapsed rows expose incomplete scans and keep the warning while refreshing or after failure", () => {
  const incomplete = { ...complete, incompleteReasons: ["entryLimit"] };
  for (const [request, phase] of [
    [idle, "incomplete"],
    [{ ...idle, isFetching: true }, "scanning"],
    [{ ...idle, isError: true }, "stale"],
  ]) {
    const collapsed = projectScanState(true, incomplete, request, false);
    assert.equal(collapsed.phase, phase);
    assert.equal(collapsed.showSummaryStatus, true);
    assert.deepEqual(collapsed.incompleteReasons, ["entryLimit"]);
    assert.equal(projectScanState(true, incomplete, request, true).showSummaryStatus, false);
  }
});

test("unknown and unavailable states remain distinct even when details are collapsed", () => {
  const unknown = { ...complete, technologies: [], frameworks: [], packageManagers: [] };
  assert.equal(projectScanState(true, unknown, idle, false).phase, "unknown");
  assert.equal(projectScanState(true, { ...unknown, unavailable: true }, idle, false).phase, "unavailable");
  assert.equal(projectScanState(false, complete, idle, false).data, undefined);
  assert.equal(projectScanState(true, undefined, { ...idle, isFetching: true }, false).phase, "scanning");
  assert.equal(projectScanState(true, { ...complete, technologies: [] }, idle, false).phase, "complete");
});

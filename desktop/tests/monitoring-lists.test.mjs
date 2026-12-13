import assert from "node:assert/strict";
import test from "node:test";

import { filterAndSortProcesses, isDevelopmentProcess, processRowKey } from "../src/pages/processes/process-list.ts";
import { filterAndSortPorts } from "../src/pages/ports/port-list.ts";
import { paginateRows } from "../src/lib/pagination.ts";

test("classifies documented development families without inferring unknown ownership", () => {
  for (const name of ["Node", "python3.12", "cargo", "java", "gopls", "git", "com.docker.backend", "postgres", "redis-server", "mysqld", "Code Helper (Plugin)"]) {
    assert.equal(isDevelopmentProcess(name), true, name);
  }
  for (const name of [null, "", "python-service", "not-node"]) assert.equal(isDevelopmentProcess(name), false, name);
});

test("filters Processes by name, PID and category and sorts numbers in both directions", () => {
  const rows = [
    { pid: 101, name: "node", cpuUsage: 20 },
    { pid: 10, name: "worker", cpuUsage: null },
    { pid: 2, name: "cargo", cpuUsage: 100 },
  ].map((process) => ({ process, development: isDevelopmentProcess(process.name) }));
  const order = (search, category, direction) =>
    filterAndSortProcesses(rows, search, category, { key: "cpuUsage", direction }).map((row) => row.process.pid);
  assert.deepEqual(order("", "all", "ascending"), [101, 2, 10]);
  assert.deepEqual(order("", "all", "descending"), [2, 101, 10]);
  assert.deepEqual(order("NODE", "development", "ascending"), [101]);
  assert.deepEqual(order("10", "unclassified", "ascending"), [10]);
  assert.notEqual(processRowKey({ pid: 2, startTime: 1 }, 1), processRowKey({ pid: 2, startTime: 2 }, 1));
});

test("filters Ports by protocol, binding scope, name, exact port and PID, or address", () => {
  const rows = [
    { id: "a", protocol: "tcp", localPort: 8080, ownerPid: 11, ownerName: "Node", localAddress: "127.0.0.1", bindingScope: "loopback" },
    { id: "b", protocol: "udp", localPort: 53, ownerPid: null, ownerName: null, localAddress: "::", bindingScope: "wildcard" },
    { id: "c", protocol: "tcp", localPort: 90, ownerPid: 2, ownerName: "worker", localAddress: "192.0.2.1", bindingScope: "specific" },
  ];
  const order = (search, protocol, scope, key, direction = "ascending") =>
    filterAndSortPorts(rows, search, protocol, scope, { key, direction }).map((row) => row.id);
  assert.deepEqual(order("", "all", "all", "localPort"), ["b", "c", "a"]);
  assert.deepEqual(order("", "all", "all", "localPort", "descending"), ["a", "c", "b"]);
  assert.deepEqual(order("", "all", "all", "ownerPid"), ["c", "a", "b"]);
  assert.deepEqual(order("", "all", "all", "ownerName"), ["a", "c", "b"]);
  assert.deepEqual(order("node", "tcp", "loopback", "localPort"), ["a"]);
  assert.deepEqual(order("::", "udp", "wildcard", "localPort"), ["b"]);
  assert.deepEqual(order("808", "all", "all", "localPort"), []);
  assert.deepEqual(order("8080", "all", "all", "localPort"), ["a"]);
  assert.deepEqual(order("11", "all", "all", "localPort"), ["a"]);
});

test("shared pagination bounds row count and clamps after rows disappear", () => {
  const rows = Array.from({ length: 51 }, (_, index) => index);
  assert.equal(paginateRows(rows, 1).visibleRows.length, 25);
  assert.deepEqual(paginateRows(rows, 3).visibleRows, [50]);
  assert.equal(paginateRows(rows.slice(0, 23), 3).page, 1);
  assert.deepEqual(paginateRows([], 2), { page: 1, pageCount: 1, visibleRows: [], first: 0, last: 0 });
});

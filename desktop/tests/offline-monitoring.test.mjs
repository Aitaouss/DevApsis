import assert from "node:assert/strict";
import test from "node:test";
import { onlineManager, QueryObserver } from "@tanstack/react-query";
import { createAppQueryClient } from "../src/providers/query-client.ts";

test("all local monitoring queries load and refresh while offline", { timeout: 2000 }, async () => {
  const client = createAppQueryClient();
  const wasOnline = onlineManager.isOnline();
  onlineManager.setOnline(false);

  try {
    for (const metric of ["platform", "info", "cpu", "memory", "disk", "processes", "ports"]) {
      let calls = 0;
      const observer = new QueryObserver(client, {
        queryKey: ["system", metric],
        queryFn: async () => ++calls,
      });
      const unsubscribe = observer.subscribe(() => {});
      try {
        const initial = await observer.refetch({ cancelRefetch: false });
        assert.equal(initial.data, 1, metric);
        const refreshed = await observer.refetch();
        assert.equal(refreshed.data, 2, metric);
        assert.equal(refreshed.fetchStatus, "idle", metric);
      } finally {
        unsubscribe();
      }
    }
    assert.equal(onlineManager.isOnline(), false);
    assert.equal(client.getQueryDefaults(["remote"]).networkMode, undefined);
  } finally {
    onlineManager.setOnline(wasOnline);
    client.clear();
  }
});

test("local monitoring retries after a connection loss", { timeout: 2000 }, async () => {
  const client = createAppQueryClient();
  const wasOnline = onlineManager.isOnline();
  let attempts = 0;
  try {
    onlineManager.setOnline(true);
    const result = await client.fetchQuery({
      queryKey: ["system", "cpu"],
      retryDelay: 0,
      queryFn: async () => {
        if (++attempts === 1) {
          onlineManager.setOnline(false);
          throw new Error("collector briefly unavailable");
        }
        return 42;
      },
    });
    assert.equal(result, 42);
    assert.equal(attempts, 2);
    assert.equal(onlineManager.isOnline(), false);
  } finally {
    onlineManager.setOnline(wasOnline);
    client.clear();
  }
});

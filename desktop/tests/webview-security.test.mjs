import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const config = JSON.parse(read("../src-tauri/tauri.conf.json"));
const capability = JSON.parse(read("../src-tauri/capabilities/default.json"));

test("production webview loads local assets and needs no inline scripts or styles", () => {
  const { csp, devCsp } = config.app.security;
  assert.deepEqual(csp, {
    "default-src": "'none'",
    "script-src": "'self'",
    "style-src": "'self'",
    "font-src": "'self'",
    "img-src": "'self' data:",
    "connect-src": "ipc: http://ipc.localhost",
    "object-src": "'none'",
    "frame-src": "'none'",
    "frame-ancestors": "'none'",
    "base-uri": "'none'",
    "form-action": "'none'",
  });
  assert.match(devCsp["connect-src"], /ws:\/\/localhost:1420/);
  assert.match(read("../index.html"), /<script src="\/theme-init\.js"><\/script>/);
});

test("only the local main webview receives the monitoring and project permissions", () => {
  assert.deepEqual(config.app.security.capabilities, [capability.identifier]);
  assert.deepEqual(capability.windows, ["main"]);
  assert.equal(capability.local ?? true, true);
  assert.equal(capability.remote, undefined);
  assert.deepEqual(capability.permissions, ["allow-monitoring", "allow-project-registry"]);

  const manifest = read("../src-tauri/permissions/monitoring.toml");
  const commandList = manifest.match(/commands\.allow = \[([^\]]+)\]/)?.[1] ?? "";
  const commands = [...commandList.matchAll(/"(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(commands.sort(), [
    "get_cpu_info", "get_disk_info", "get_memory_info", "get_platform",
    "get_port_info", "get_process_info", "get_system_info",
  ]);

  const registry = read("../src-tauri/permissions/project.toml");
  const registryList = registry.match(/commands\.allow = \[([^\]]+)\]/)?.[1] ?? "";
  const registryCommands = [...registryList.matchAll(/"(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(registryCommands.sort(), [
    "detect_project_technologies", "discover_projects", "inspect_project_git", "inspect_project_runtime", "list_projects", "list_run_profiles", "pick_project_directory",
    "register_discovered_projects", "register_project",
    "remove_project", "remove_run_profile", "rename_project", "save_run_profile",
  ]);
});

test("local theme bootstrap respects preferences and tolerates corrupt storage", () => {
  const bootstrap = read("../public/theme-init.js");
  for (const [stored, prefersDark, expected] of [
    ['{"state":{"theme":"light"}}', true, "light"],
    ['{"state":{"theme":"dark"}}', false, "dark"],
    ['{"state":{"theme":"system"}}', true, "dark"],
    ['{"state":{"theme":"system"}}', false, "light"],
    ["broken JSON", false, "dark"],
  ]) {
    let dark;
    const root = { style: {}, classList: { toggle: (name, enabled) => {
      assert.equal(name, "dark");
      dark = enabled;
    } } };
    runInNewContext(bootstrap, {
      document: { documentElement: root },
      localStorage: { getItem: (key) => {
        assert.equal(key, "devapsis-preferences");
        return stored;
      } },
      window: { matchMedia: () => ({ matches: prefersDark }) },
    });
    assert.equal(root.style.colorScheme, expected);
    assert.equal(dark, expected === "dark");
  }
});

test("a failed monitoring refresh keeps its last good result and can recover", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const queryKey = ["system", "cpu"];
  const previous = { usage: 15, sampledAt: 100 };
  const recovered = { usage: 20, sampledAt: 200 };

  try {
    await client.fetchQuery({ queryKey, queryFn: async () => previous });
    await assert.rejects(
      client.fetchQuery({ queryKey, queryFn: async () => { throw new Error("collection failed"); } }),
      /collection failed/,
    );
    assert.equal(client.getQueryState(queryKey).status, "error");
    assert.deepEqual(client.getQueryData(queryKey), previous);

    await client.fetchQuery({ queryKey, queryFn: async () => recovered });
    assert.equal(client.getQueryState(queryKey).status, "success");
    assert.deepEqual(client.getQueryData(queryKey), recovered);
  } finally {
    client.clear();
  }
});

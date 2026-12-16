import assert from "node:assert/strict";
import test from "node:test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { createMemoryRouter, matchPath } from "react-router";
import {
  PROJECTS_PATH, PROJECT_DETAILS_ROUTE, projectDetailsPath, projectDetailsState, projectTab,
} from "../src/pages/projects/project-route.ts";
import {
  projectsQuery, projectDetailsRegistryQuery, projectGitQuery, projectRuntimeQuery, projectTechnologiesQuery,
} from "../src/pages/projects/project-queries.ts";
import { projectService } from "../src/services/project.service.ts";

const project = { id: "42", name: "Fixture", path: "/fixture", registeredAt: 123, availability: "available" };
const idle = { isPending: false, isFetching: false, isError: false };

test("project names navigate by stable ID and the Projects route is a deterministic back target", async () => {
  const router = createMemoryRouter([
    { path: PROJECTS_PATH, id: "list" },
    { path: PROJECT_DETAILS_ROUTE, id: "details" },
  ], { initialEntries: [PROJECTS_PATH] });
  try {
    await router.navigate(projectDetailsPath(project.id));
    assert.equal(router.state.matches.at(-1).route.id, "details");
    assert.equal(router.state.matches.at(-1).params.projectId, "42");
    assert.equal(matchPath(PROJECT_DETAILS_ROUTE, projectDetailsPath({ ...project, name: "Renamed" }.id)).params.projectId, "42");
    await router.navigate("?tab=git", { replace: true });
    assert.equal(projectTab(new URLSearchParams(router.state.location.search).get("tab")), "git");
    await router.navigate(-1);
    assert.equal(router.state.location.pathname, PROJECTS_PATH);
    assert.equal(projectTab("unsupported"), "overview");
    assert.equal(projectTab("runtime"), "runtime");
    assert.equal(projectTab("scripts"), "scripts");
  } finally {
    router.dispose();
  }
});

test("missing registrations stay distinct from loading, failed and cached registrations", () => {
  assert.equal(projectDetailsState("99", { ...idle, data: [project] }).status, "missing");
  assert.equal(projectDetailsState("99", { ...idle, data: [], isFetching: true }).status, "loading");
  assert.equal(projectDetailsState("99", { ...idle, data: [], isError: true }).status, "error");
  assert.equal(projectDetailsState("42", { ...idle, data: [project], isError: true }).project, project);
  assert.equal(projectDetailsState("42", { ...idle, data: [], isFetching: false }).status, "missing");
});

test("details reuse registry and inspection cache entries without requesting them on mount", () => {
  const client = new QueryClient();
  const snapshots = [
    [projectsQuery, projectDetailsRegistryQuery(project.id), [project]],
    [projectTechnologiesQuery(project), projectTechnologiesQuery(project), { technologies: [], frameworks: [], packageManagers: [] }],
    [projectGitQuery(project), projectGitQuery(project), { state: "notRepository" }],
    [projectRuntimeQuery(project), projectRuntimeQuery(project), { processesAvailable: false }],
  ];
  let requests = 0;
  const unsubscribers = [];
  try {
    for (const [listOptions, detailsOptions, cached] of snapshots) {
      client.setQueryData(listOptions.queryKey, cached);
      const observer = new QueryObserver(client, {
        ...detailsOptions,
        queryFn: async () => { requests++; return cached; },
      });
      unsubscribers.push(observer.subscribe(() => {}));
      assert.equal(observer.getCurrentResult().data, cached);
    }
    assert.equal(requests, 0);
    assert.equal(projectGitQuery({ ...project, availability: "missing" }).enabled, false);
    assert.equal(projectTechnologiesQuery(project, false).enabled, false);
    const runtime = projectRuntimeQuery({ ...project, availability: "missing" });
    assert.equal(runtime.enabled, false);
    assert.equal(runtime.networkMode, "always");
    assert.equal(runtime.refetchInterval, undefined);
  } finally {
    for (const unsubscribe of unsubscribers) unsubscribe();
    client.clear();
  }
});

test("route remount reuses an already running native technology inspection", async (t) => {
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  let requests = 0;
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    __TAURI_INTERNALS__: {
      invoke(command) {
        assert.equal(command, "detect_project_technologies");
        requests++;
        started.resolve();
        return response.promise;
      },
    },
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  });
  const list = new AbortController();
  const first = projectService.detectTechnologies(project.id, list.signal);
  await started.promise;
  list.abort();
  const details = projectService.detectTechnologies(project.id, new AbortController().signal);
  response.resolve({ technologies: [] });
  assert.deepEqual(await first, await details);
  assert.equal(requests, 1);
});

test("registration availability changes invalidate cached evidence without starting an inspection", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  let registered = [{ ...project, availability: "missing" }];
  const calls = [];
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    __TAURI_INTERNALS__: { async invoke(command) {
      calls.push(command);
      return registered;
    } },
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  });
  const client = new QueryClient();
  try {
    client.setQueryData(projectsQuery.queryKey, [project]);
    const keys = [projectGitQuery(project), projectTechnologiesQuery(project), projectRuntimeQuery(project)];
    for (const option of keys) {
      assert.equal(option.gcTime, 15 * 60 * 1000);
      client.setQueryData(option.queryKey, {});
    }
    await client.fetchQuery(projectsQuery);
    for (const option of keys) assert.equal(client.getQueryState(option.queryKey).isInvalidated, true);
    assert.deepEqual(calls, ["list_projects"]);
    registered = [];
    await client.fetchQuery(projectsQuery);
    for (const option of keys) assert.equal(client.getQueryState(option.queryKey), undefined);
    assert.deepEqual(calls, ["list_projects", "list_projects"]);
  } finally {
    client.clear();
  }
});

test("project registry and all inspection queries complete when the WebView is offline", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const wasOnline = onlineManager.isOnline();
  const calls = [];
  onlineManager.setOnline(false);
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    __TAURI_INTERNALS__: { async invoke(command) {
      calls.push(command);
      return command === "list_projects" ? [project] : {};
    } },
  } });
  const client = new QueryClient();
  t.after(() => {
    client.clear();
    onlineManager.setOnline(wasOnline);
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  });
  await client.fetchQuery(projectsQuery);
  await client.fetchQuery(projectTechnologiesQuery(project));
  await client.fetchQuery(projectGitQuery(project));
  await client.fetchQuery(projectRuntimeQuery(project));
  assert.deepEqual(calls, [
    "list_projects", "detect_project_technologies", "inspect_project_git", "inspect_project_runtime",
  ]);
});

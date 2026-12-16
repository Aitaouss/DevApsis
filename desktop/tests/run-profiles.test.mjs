import assert from "node:assert/strict";
import test from "node:test";
import { filterDiscoveredCommands, profileDialogNavigation, profilePreview, scriptProfile } from "../src/pages/projects/run-profile-config.ts";
import { projectTab } from "../src/pages/projects/project-route.ts";

test("run profiles have a dedicated details tab", () => {
  assert.equal(projectTab("profiles"), "profiles");
});

test("conflicting and unknown script managers require an explicit selection", () => {
  const source = { name: "build && echo preview", directory: "packages/web", managers: ["npm", "pnpm"] };
  assert.equal(scriptProfile(source).executable, "");
  assert.deepEqual(scriptProfile({ ...source, managers: [] }).args, []);
  assert.deepEqual(scriptProfile(source, "pnpm"), {
    name: source.name, executable: "pnpm", args: ["run", source.name], directory: source.directory,
  });
  assert.equal(scriptProfile({ ...source, managers: ["Yarn"] }).executable, "yarn");
});

test("preview distinguishes literal arguments and preserves empty arguments", () => {
  assert.equal(profilePreview({ executable: "/path with spaces/tool", args: ["", "one two", "--flag"] }),
    '"/path with spaces/tool" "" "one two" --flag');
});

test("command picker searches package, directory, names and previews while preserving groups", () => {
  const script = { name: "dev", command: "vite --host localhost" };
  const suggestion = { manager: "Cargo", command: "cargo check", executable: "cargo", args: ["check"] };
  const groups = [
    { package: "Web app", directory: "packages/site", scripts: [script], suggestions: [] },
    { package: null, directory: "native", scripts: [], suggestions: [suggestion] },
  ];
  assert.deepEqual(filterDiscoveredCommands(groups, " WEB "), [groups[0]]);
  assert.deepEqual(filterDiscoveredCommands(groups, "packages/site"), [groups[0]]);
  assert.deepEqual(filterDiscoveredCommands(groups, "localhost"), [groups[0]]);
  assert.deepEqual(filterDiscoveredCommands(groups, "cargo"), [groups[1]]);
  assert.deepEqual(filterDiscoveredCommands(groups, "dev"), [groups[0]]);
  assert.deepEqual(filterDiscoveredCommands(groups, "missing"), []);
  assert.equal(filterDiscoveredCommands(groups, " "), groups);
});

test("only discovered review supports Back, while cancel closes the dialog", () => {
  assert.deepEqual(profileDialogNavigation(true, false), { open: true, pickerVisible: true, canGoBack: false });
  assert.deepEqual(profileDialogNavigation(true, true), { open: true, pickerVisible: false, canGoBack: true });
  assert.deepEqual(profileDialogNavigation(true, false), { open: true, pickerVisible: true, canGoBack: false });
  assert.deepEqual(profileDialogNavigation(false, true), { open: true, pickerVisible: false, canGoBack: false });
  assert.deepEqual(profileDialogNavigation(false, false), { open: false, pickerVisible: false, canGoBack: false });
});

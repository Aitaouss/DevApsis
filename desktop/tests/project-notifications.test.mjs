import assert from "node:assert/strict";
import test from "node:test";
import { bulkRegistrationNotification, discoveryNotification } from "../src/pages/projects/project-notifications.ts";

test("picker cancellation produces no discovery notification", () => {
  assert.equal(discoveryNotification(null), null);
});

test("discovery distinguishes empty results, complete results and incomplete scans", () => {
  assert.equal(discoveryNotification({ candidates: [], truncated: false, skipped: 0 }).title, "No projects found");
  assert.match(discoveryNotification({ candidates: [{}], truncated: false, skipped: 0 }).description, /Found 1 project\./);
  assert.equal(discoveryNotification({ candidates: [{}], truncated: true, skipped: 0 }).type, "warning");
  assert.equal(discoveryNotification({ candidates: [], truncated: false, skipped: 1 }).type, "warning");
});

test("bulk registration produces one notification summarizing each outcome", () => {
  assert.deepEqual(bulkRegistrationNotification(3, 0), { type: "success", title: "Registration complete", description: "Added 3 projects to your registry." });
  const partial = bulkRegistrationNotification(2, 1);
  assert.equal(partial.type, "warning");
  assert.match(partial.description, /Registered: 2\. Failed: 1/);
  const failed = bulkRegistrationNotification(0, 3);
  assert.equal(failed.type, "error");
  assert.match(failed.description, /Failed: 3/);
});

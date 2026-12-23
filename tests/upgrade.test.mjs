import { test } from "node:test";
import assert from "node:assert/strict";
import { allPassed, candidate, inspectRuns, required, verifyCommit, verifyPull } from "../scripts/upgrade.mjs";

const tools = "ax2/zicode-tools", desktop = "ax2/zicode-studio-desktop";
const pin = { format: 1, id: "@zicode/studio-sdk", version: "1.0.2", contract: "1.0.0",
  revision: "1".repeat(40), sha256: "a".repeat(64) };
const asset = { name: "studio-sdk.json", digest: "sha256:" + "b".repeat(64), size: 456, state: "uploaded" };
const release = { draft: false, prerelease: false, published_at: "2026-12-23", tag_name: "v1.0.10", assets: [asset] };
const tag = { ref: "refs/tags/v1.0.10", object: { type: "commit", sha: "2".repeat(40) } };

test("accepts numeric compatible upgrades, no-ops on the same release, rejects replacement or downgrade", () => {
  const next = candidate(pin, release, tag);
  assert.equal(next.version, "1.0.10");
  assert.equal(next.sha256, "b".repeat(64));
  assert.equal(candidate(next, release, tag), null);
  assert.throws(() => candidate({ ...next, revision: pin.revision }, release, tag), /replaced/);
  assert.throws(() => candidate({ ...pin, version: "1.1.0" }, release, tag), /downgrade/);
  assert.throws(() => candidate(pin, { ...release, tag_name: "v2.0.0" }, { ...tag, ref: "refs/tags/v2.0.0" }));
});

test("only the expected stable asset on an exact tag is eligible", () => {
  for (const delta of [{ draft: true }, { prerelease: true }, { tag_name: "v1.1.0-beta" },
    { assets: [] }, { assets: [asset, asset] }, { assets: [{ ...asset, digest: "" }] },
    { assets: [{ ...asset, size: 32 * 1024 * 1024 }] }, { assets: [{ ...asset, state: "pending" }] }]) {
    assert.throws(() => candidate(pin, { ...release, ...delta }, tag));
  }
  assert.throws(() => candidate(pin, release, { ...tag, ref: "refs/tags/v1.0.11" }));
  assert.throws(() => required("another/owner"));
});

const plan = { repo: tools, head: "approved", branch: "automation/studio-sdk-test", number: 4, tree: "verified", base: "base" };
const side = (ref, sha) => ({ ref, sha, repo: { full_name: tools } });
const pr = { state: "open", draft: false, number: 4, user: { login: "github-actions[bot]" }, commits: 1, changed_files: 1,
  head: side(plan.branch, plan.head), base: side("main", plan.base), requested_reviewers: [], requested_teams: [] };
const files = [{ filename: "studio-sdk.lock.json", status: "modified" }];
test("approves only the original one-lock bot proposal without pending review", () => {
  verifyPull(pr, files, [], plan);
  for (const delta of [{ state: "closed" }, { draft: true }, { number: 5 }, { commits: 2 }, { requested_reviewers: ["owner"] },
    { requested_teams: ["team"] }, { head: side(plan.branch, "changed") }, { base: side("main", "new") },
    { user: { login: "someone" } }, { head: { ...pr.head, repo: { full_name: "fork/zicode-tools" } } }]) {
    assert.throws(() => verifyPull({ ...pr, ...delta }, files, [], plan));
  }
  assert.throws(() => verifyPull(pr, files, [{ state: "CHANGES_REQUESTED" }], plan));
  assert.throws(() => verifyPull(pr, [...files, ...files], [], plan));
  assert.throws(() => verifyPull(pr, [{ ...files[0], filename: "package.json" }], [], plan));
  assert.throws(() => verifyPull(pr, [{ ...files[0], status: "renamed" }], [], plan));
});

test("requires the prepared tree and one parent before and after squash", () => {
  const commit = { tree: { sha: "verified" }, parents: [{ sha: "base" }] };
  verifyCommit(commit, plan);
  assert.throws(() => verifyCommit({ ...commit, tree: { sha: "other" } }, plan));
  assert.throws(() => verifyCommit({ ...commit, parents: [{ sha: "later" }] }, plan));
  assert.throws(() => verifyCommit({ ...commit, parents: [...commit.parents, ...commit.parents] }, plan));
});

const run = { id: 1, check_suite_id: 125, head_sha: plan.head, head_branch: plan.branch, event: "pull_request",
  path: required(tools)[0], head_repository: { full_name: tools }, status: "completed", conclusion: "success",
  pull_requests: [{ number: plan.number }] };
const inspect = (...runs) => inspectRuns({ total_count: runs.length, workflow_runs: runs }, plan);
const check = { name: "verify", status: "completed", conclusion: "success", check_suite: { id: 125 } };
const publish = { ...check, name: "publish", conclusion: "skipped" };
const status = { total_count: 0, statuses: [] };
const inv = (...checks) => ({ total_count: checks.length, check_runs: checks });

test("unrelated workflows and untrusted heads cannot receive an approval", () => {
  assert.equal(inspect({ ...run, conclusion: "action_required" })[0].id, run.id);
  for (const delta of [{ head_sha: "old" }, { event: "push" }, { path: "fake" }, { head_branch: "dev" },
    { head_repository: { full_name: "another/zicode-tools" } }, { pull_requests: [{ number: 21 }] }]) {
    assert.deepEqual(inspect({ ...run, ...delta, conclusion: "action_required" }), [undefined]);
  }
  assert.throws(() => inspect(run, run));
  assert.throws(() => inspect({ ...run, conclusion: "failure" }));
  assert.throws(() => inspectRuns({ total_count: 2, workflow_runs: [run] }, plan));
});

test("all real checks must pass and only the tag publisher can be skipped", () => {
  const runs = inspect(run);
  assert(allPassed(runs, inv(check, publish), status));
  assert(!allPassed(runs, inv(publish), status));
  assert(!allPassed(runs, inv({ ...check, check_suite: { id: 126 } }), status));
  assert(!allPassed(runs, inv(check, { ...check, name: "extra", status: "in_progress" }), status));
  for (const other of [{ ...check, name: "extra", conclusion: "failure" }, { ...publish, name: "unknown" },
    { ...publish, conclusion: "success" }, { ...publish, check_suite: { id: 6 } }]) {
    assert.throws(() => allPassed(runs, inv(check, other), status));
  }
  assert.throws(() => allPassed(runs, inv(check), { total_count: 1, statuses: [{}], state: "failure" }));
  assert.throws(() => allPassed(runs, { ...inv(check), total_count: 41 }, status));
  assert(!allPassed(runs, inv(check), { total_count: 1, statuses: [{}], state: "pending" }));
});

test("desktop requires both Windows suites on the same PR", () => {
  const rs = required(desktop).map((path, i) => ({ ...run, path, head_repository: { full_name: desktop }, check_suite_id: 610 + i }));
  const runs = inspectRuns({ total_count: 2, workflow_runs: rs }, { ...plan, repo: desktop });
  const a = { ...check, name: "Verify six Studio apps", check_suite: { id: 610 } };
  const b = { ...check, name: "Windows lightweight checks", check_suite: { id: 611 } };
  assert.equal(runs.length, 2);
  assert(!allPassed(runs, inv(a), status));
  assert(allPassed(runs, inv(a, b), status));
  assert.throws(() => allPassed(runs, inv(a, { ...b, conclusion: "skipped" }), status));
});

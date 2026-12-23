// This entire action is pinned to a reviewed commit by each consumer. No
// checkout, dependency installation, dynamic imports or script execution from
// either the candidate or the consumer is allowed in the write-enabled job.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { decode, download, hash, limit, stable, validatePin } from "./studio-sdk.mjs";

const publisher = "ax2/zicode-studio-sdk";
const desktop = "ax2/zicode-studio-desktop";
const consumers = new Set([desktop, "ax2/zicode-tools", "ax2/zicode-studio-blog", "ax2/zicode-studio-mail",
  "ax2/zicode-studio-browser", "ax2/zicode-studio-notes", "ax2/zicode-studio-visual-assets"]);
const lock = "studio-sdk.lock.json";
const bot = "github-actions[bot]";
const file = path => ".github/workflows/" + path + ".yml";
const records = new Map([
  [file("windows-light-checks"), "Windows lightweight checks"],
  [file("studio-app-checks"), "Verify six Studio apps"],
  [file("release"), "verify"],
]);
export function required(repo) {
  assert(consumers.has(repo), "Not a Studio SDK consumer");
  return repo === desktop ? [file("studio-app-checks"), file("windows-light-checks")] : [file("release")];
}

function api(repo, path, method = "GET", data) {
  const args = ["api", "repos/" + repo + "/" + path, "--method", method];
  if (data) args.push("--input", "-");
  const out = execFileSync("gh", args, {
    input: data ? JSON.stringify(data) : undefined, encoding: "utf8", maxBuffer: 12 * 1024 * 1024,
  });
  return JSON.parse(out.trim() || "null");
}
function content(repo, ref, filename) {
  const blob = api(repo, "contents/" + filename + "?ref=" + ref);
  assert(blob.type === "file" && blob.encoding === "base64" && blob.size < 64000, "Invalid consumer metadata");
  return Buffer.from(blob.content, "base64").toString("utf8");
}

export function candidate(current, release, tag) {
  validatePin(current);
  assert(!release.draft && !release.prerelease && release.published_at, "Expected a public stable release");
  const version = release.tag_name.slice(1);
  assert(release.tag_name === "v" + version && stable(version), "Invalid SDK tag");
  const matches = release.assets.filter(a => a.name === "studio-sdk.json");
  const asset = matches[0];
  assert(matches.length === 1 && asset.state === "uploaded" && asset.size > 0 && asset.size < limit &&
    /^sha256:[0-9a-f]{64}$/.test(asset.digest), "Missing SDK asset receipt");
  assert(tag.ref === "refs/tags/v" + version && tag.object.type === "commit", "Expected an exact lightweight release tag");
  const next = validatePin({ ...current, version, revision: tag.object.sha, sha256: asset.digest.slice(7) });
  if (next.version === current.version) {
    assert.deepEqual(next, current, "Published SDK was replaced");
    return null;
  }
  const previous = current.version.split(".").map(Number), parts = version.split(".").map(Number);
  const changed = parts.findIndex((n, i) => n !== previous[i]);
  assert(changed > 0 && parts[changed] > previous[changed], "SDK downgrade or major change refused");
  return next;
}

export function verifyCommit(commit, plan) {
  assert(commit.parents.length === 1 && commit.parents[0].sha === plan.base && commit.tree.sha === plan.tree,
    "Expected exactly the prepared lock change on the original main");
}
export function verifyPull(pr, files, reviews, plan) {
  const { repo, base, head, branch, number } = plan;
  assert(pr.state === "open" && !pr.draft && pr.number === number && pr.user.login === bot &&
    pr.head.repo.full_name === repo && pr.base.repo.full_name === repo && pr.head.ref === branch &&
    pr.head.sha === head && pr.base.ref === "main" && pr.base.sha === base && pr.commits === 1,
    "Unexpected author, repository, branch or stale PR");
  assert(pr.changed_files === 1 && files.length === 1 && files[0].status === "modified" &&
    files[0].filename === lock, "An SDK update must only change its lock");
  assert(!pr.requested_reviewers.length && !pr.requested_teams.length && reviews.length < 100 &&
    !reviews.some(r => r.state === "CHANGES_REQUESTED"), "Review pending or incomplete");
}

export function inspectRuns(result, plan) {
  const { repo, head, branch, number } = plan;
  assert(result.total_count === result.workflow_runs.length, "Incomplete workflow inventory");
  return required(repo).map(path => {
    const matched = result.workflow_runs.filter(r => r.path === path && r.head_sha === head &&
      r.event === "pull_request" && r.head_branch === branch && r.head_repository?.full_name === repo &&
      (!r.pull_requests?.length || r.pull_requests.some(p => p.number === number)));
    assert(matched.length <= 1, "Ambiguous workflow " + path);
    const run = matched[0];
    if (run?.status === "completed") {
      assert(["success", "action_required"].includes(run.conclusion), "Required workflow did not pass: " + path);
    }
    return run;
  });
}

export function allPassed(runs, inventory, statuses) {
  const checks = inventory.check_runs;
  assert(inventory.total_count === checks.length && statuses.total_count === statuses.statuses.length, "Incomplete check inventory");
  for (const r of runs) {
    if (!r || r.status !== "completed" || r.conclusion !== "success") return false;
    const matched = checks.filter(c => c.check_suite?.id === r.check_suite_id && c.name === records.get(r.path));
    if (matched.length === 0) return false;
    assert(matched.length === 1 && matched[0].conclusion === "success", "Expected a successful validation job");
  }
  for (const c of checks) {
    if (c.status !== "completed") return false;
    // App workflows have a tag-only publisher. It must not run on a PR.
    if (c.name === "publish" && runs.some(r => r.path === file("release") && r.check_suite_id === c.check_suite?.id)) {
      assert(c.conclusion === "skipped", "A PR may not publish");
    } else assert(c.conclusion === "success", "Failed or skipped check: " + c.name);
  }
  if (!statuses.total_count) return true;
  if (statuses.state === "pending") return false;
  assert(statuses.state === "success", "External status failed");
  return true;
}

function propose(repo, base, pin) {
  const data = JSON.stringify(pin, null, 2) + "\n";
  const branch = "automation/studio-sdk-" + base.slice(0, 12) + "-" + hash(data).slice(0, 16);
  const prs = api(repo, "pulls?state=all&base=main&head=ax2:" + branch);
  assert(prs.length <= 1, "Ambiguous SDK proposals");
  if (prs.length && prs[0].state !== "open") {
    console.log("Respecting the closed proposal", prs[0].html_url);
    return;
  }
  const tree = api(repo, "git/trees", "POST", {
    base_tree: api(repo, "git/commits/" + base).tree.sha,
    tree: [{ path: lock, mode: "100644", type: "blob", content: data }],
  }).sha;
  const plan = { repo, base, branch, tree, data };
  if (prs.length) return { ...plan, head: prs[0].head.sha, number: prs[0].number };
  const ref = "refs/heads/" + branch;
  let head = api(repo, "git/matching-refs/heads/" + branch).find(r => r.ref === ref)?.object.sha;
  const title = "Update Studio SDK to " + pin.version;
  if (head) verifyCommit(api(repo, "git/commits/" + head), plan);
  else {
    head = api(repo, "git/commits", "POST", { message: title, tree, parents: [base] }).sha;
    api(repo, "git/refs", "POST", { ref, sha: head });
  }
  const body = "[Studio SDK v" + pin.version + "](https://github.com/" + publisher + "/releases/tag/v" + pin.version +
    ") · contract " + pin.contract + "\n\nSHA-256 \x60" + pin.sha256 + "\x60";
  const pr = api(repo, "pulls", "POST", { title, body, head: branch, base: "main" });
  console.log("Proposed", pr.html_url);
  return { ...plan, head, number: pr.number };
}

const main = repo => api(repo, "git/ref/heads/main").object.sha;
function checkPlan(plan) {
  const { repo, head, base, number, data } = plan;
  const p = "pulls/" + number;
  verifyCommit(api(repo, "git/commits/" + head), plan);
  assert.equal(content(repo, head, lock), data, "SDK lock differs from the verified release");
  const files = api(repo, p + "/files"), reviews = api(repo, p + "/reviews?per_page=100");
  const pr = api(repo, p);
  verifyPull(pr, files, reviews, plan);
  assert.equal(main(repo), base, "Main advanced; revalidate a new proposal");
  return pr;
}

async function merge(plan) {
  const { repo, head, number } = plan;
  checkPlan(plan);
  const approved = new Set();
  for (let i = 0; i < 180; i++) {
    await wait(15000);
    const runs = inspectRuns(api(repo, "actions/runs?event=pull_request&head_sha=" + head + "&per_page=100"), plan);
    for (const r of runs) {
      if (r?.status !== "completed" || r.conclusion !== "action_required" || approved.has(r.id)) continue;
      checkPlan(plan);
      api(repo, "actions/runs/" + r.id + "/approve", "POST");
      approved.add(r.id);
      console.log("Approved verified PR workflow", r.id);
    }
    if (!runs.every(r => r?.status === "completed" && r.conclusion === "success")) continue;
    const pr = checkPlan(plan);
    if (pr.mergeable === null) continue;
    assert(pr.mergeable && pr.mergeable_state === "clean", "PR is not cleanly mergeable");
    if (!allPassed(runs, api(repo, "commits/" + head + "/check-runs?per_page=100"),
      api(repo, "commits/" + head + "/status?per_page=100"))) continue;
    assert.equal(main(repo), plan.base, "Changed base before merge");
    const result = api(repo, "pulls/" + number + "/merge", "PUT", { sha: head, merge_method: "squash" });
    assert(result.merged, "Merge refused");
    verifyCommit(api(repo, "git/commits/" + result.sha), plan);
    console.log("Merged", pr.html_url, result.sha);
    return;
  }
  throw Error("Checks timed out; proposal left open");
}

async function run() {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: base, GITHUB_EVENT_NAME: event, GITHUB_REF: ref } = process.env;
  required(repo);
  assert(["schedule", "workflow_dispatch"].includes(event) && ref === "refs/heads/main" &&
    base === main(repo), "Run only from the current main");
  const current = validatePin(JSON.parse(content(repo, base, lock)));
  const release = api(publisher, "releases/latest");
  assert(/^v\d+\.\d+\.\d+$/.test(release.tag_name), "Stable tag required");
  const next = candidate(current, release, api(publisher, "git/ref/tags/" + release.tag_name));
  if (!next) return console.log("Studio SDK already current", current.version);
  const files = decode(next, download(next));
  const layout = JSON.parse(content(repo, base, "studio-sdk.files.json"));
  assert(Object.values(layout).every(source => Object.hasOwn(files, source)), "SDK is missing a required module");
  console.log("Verified SDK", current.version, "->", next.version, next.sha256);
  assert.equal(main(repo), base, "Main advanced during verification");
  const plan = propose(repo, base, next);
  if (plan) await merge(plan);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();

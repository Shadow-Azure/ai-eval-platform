import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import test from "node:test";

import { materializeSnapshot, parseAssetBundle } from "../../runner/lib/asset-bundle.mjs";

function sha256(text) {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

function bundleFor(files, { snapshotId = "snap-1", commit = "a".repeat(40), modes = {} } = {}) {
  const entries = Object.keys(files)
    .sort()
    .map((path) => ({
      path,
      sha256: sha256(files[path]),
      size: Buffer.byteLength(files[path]),
      mode: modes[path] ?? "100644",
      content_base64: Buffer.from(files[path]).toString("base64"),
    }));
  const treeDigest = sha256(
    entries.map((item) => `${item.path}\0${item.sha256}`).join("\n"),
  );
  const document = {
    schema_version: "1.0",
    snapshot_id: snapshotId,
    resolved_commit: commit,
    tree_digest: treeDigest,
    files: entries,
  };
  const gzip = gzipSync(Buffer.from(JSON.stringify(document)));
  return {
    gzip,
    snapshot: {
      snapshot_id: snapshotId,
      resolved_commit: commit,
      tree_digest: treeDigest,
      asset_count: 2,
      bundle_digest: sha256(gzip),
    },
  };
}

const assetFiles = {
  "skills/brainstorming/SKILL.md": "# brainstorming\n",
  "skills/brainstorming/scripts/run.sh": "#!/bin/sh\n",
  "commands/ship-check.md": "# ship\n",
};

test("materializes exactly the verified snapshot at user level and removes stale assets", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "asset-bundle-"));
  // Both roots can hold stale assets: the project .claude and the user-level
  // config dir. Issue #493 keeps only the effective user-level tree.
  mkdirSync(join(workspace, ".claude", "skills", "project-stale"), { recursive: true });
  writeFileSync(join(workspace, ".claude", "skills", "project-stale", "SKILL.md"), "# stale\n");
  const configRoot = join(workspace, ".runtime-home", ".claude");
  mkdirSync(join(configRoot, "skills", "stale"), { recursive: true });
  writeFileSync(join(configRoot, "skills", "stale", "SKILL.md"), "# stale\n");

  const { gzip, snapshot } = bundleFor(assetFiles, {
    modes: { "skills/brainstorming/scripts/run.sh": "100755" },
  });
  const bundlePath = join(workspace, "bundle.json.gz");
  writeFileSync(bundlePath, gzip);

  const written = await materializeSnapshot(
    { ...snapshot, bundle_url: `file://${bundlePath}` },
    workspace,
  );
  assert.deepEqual(written, [
    "commands/ship-check.md",
    "skills/brainstorming/SKILL.md",
    "skills/brainstorming/scripts/run.sh",
  ]);
  assert.equal(
    readFileSync(join(configRoot, "skills", "brainstorming", "SKILL.md"), "utf8"),
    "# brainstorming\n",
  );
  assert.equal(readFileSync(join(configRoot, "commands", "ship-check.md"), "utf8"), "# ship\n");
  assert.ok(
    (statSync(join(configRoot, "skills", "brainstorming", "scripts", "run.sh")).mode & 0o111) !== 0,
    "snapshot executable mode is preserved",
  );
  assert.throws(
    () => readFileSync(join(configRoot, "skills", "stale", "SKILL.md")),
    /ENOENT/,
  );
  assert.throws(
    () => readFileSync(join(workspace, ".claude", "skills", "project-stale", "SKILL.md")),
    /ENOENT/,
    "the project .claude is removed so native scope precedence cannot win",
  );
});

test("honors an explicit config directory", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "asset-bundle-"));
  const configDir = join(workspace, "custom-home", ".claude");
  const { gzip, snapshot } = bundleFor(assetFiles);
  const bundlePath = join(workspace, "bundle.json.gz");
  writeFileSync(bundlePath, gzip);
  const written = await materializeSnapshot(
    { ...snapshot, bundle_url: `file://${bundlePath}` },
    workspace,
    { configDir },
  );
  assert.deepEqual(written, [
    "commands/ship-check.md",
    "skills/brainstorming/SKILL.md",
    "skills/brainstorming/scripts/run.sh",
  ]);
  assert.equal(
    readFileSync(join(configDir, "commands", "ship-check.md"), "utf8"),
    "# ship\n",
  );
});

test("rejects a tampered bundle or mismatched tree digest", () => {
  const { gzip, snapshot } = bundleFor(assetFiles);
  const parsed = parseAssetBundle(gzip, snapshot);
  assert.deepEqual(Object.keys(parsed).sort(), Object.keys(assetFiles).sort());

  assert.throws(
    () => parseAssetBundle(Buffer.concat([gzip, Buffer.from("x")]), snapshot),
    /digest/,
  );
  assert.throws(
    () => parseAssetBundle(gzip, { ...snapshot, tree_digest: sha256("wrong") }),
    /资产树 digest/,
  );
  assert.throws(
    () => parseAssetBundle(gzip, { ...snapshot, resolved_commit: "b".repeat(40) }),
    /commit/,
  );
});

test("missing snapshot means no injection; missing URL is an explicit failure", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "asset-bundle-"));
  // A repository-provided project .claude must not survive even when the run
  // has no asset source (issue #493).
  mkdirSync(join(workspace, ".claude", "skills", "repo-stale"), { recursive: true });
  writeFileSync(join(workspace, ".claude", "skills", "repo-stale", "SKILL.md"), "# stale\n");
  assert.deepEqual(await materializeSnapshot({}, workspace), []);
  assert.throws(
    () => readFileSync(join(workspace, ".claude", "skills", "repo-stale", "SKILL.md")),
    /ENOENT/,
  );
  await assert.rejects(
    () =>
      materializeSnapshot(
        { snapshot_id: "snap-1", asset_count: 1, resolved_commit: "a".repeat(40) },
        workspace,
      ),
    (error) => error.code === "asset_bundle_missing",
  );
});

test("declared assets without snapshot id fail instead of skipping injection", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "asset-bundle-"));
  await assert.rejects(
    () =>
      materializeSnapshot(
        { asset_count: 1, resolved_commit: "a".repeat(40) },
        workspace,
      ),
    (error) => error.code === "asset_snapshot_missing",
  );
});

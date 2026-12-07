import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  collectImageCacheGc,
  matchesRepository,
  parseDf,
  planImageCacheGc,
  repositoryOfRef,
  summarizeImageCacheGc,
} from "../../runner/lib/image-cache-gc.mjs";
import { parseArgs } from "../../runner/scripts/image-cache-gc.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-07T12:00:00Z");
const iso = (ageMs) => new Date(NOW - ageMs).toISOString();

function image(id, ageMs, { repo = "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907", size = 1_000, created } = {}) {
  return {
    id: `sha256:${id.padEnd(64, "0")}`,
    refs: [`${repo}:latest`],
    createdAt: created ?? iso(ageMs),
    sizeBytes: size,
  };
}

function df(usedPercent, { total = 100_000, used = null } = {}) {
  const usedBytes = used ?? (total * usedPercent) / 100;
  return { usedPercent, totalBytes: total, usedBytes };
}

function plan(images, options = {}, extra = {}) {
  return planImageCacheGc({
    images,
    now: NOW,
    options: { minAgeMs: 0, maxAgeMs: 30 * DAY, maxImages: 10, ...options },
    ...extra,
  });
}

test("only dataset repositories are candidates", () => {
  const result = plan(
    [
      image("a", 2 * DAY, { repo: "swebench/older" }),
      image("b", 1 * DAY, { repo: "swebench/newer" }),
      image("c", 3 * DAY, { repo: "registry.example.com/platform/api" }),
    ],
    { maxImages: 1 },
  );
  assert.deepEqual(
    result.remove.map((item) => item.image.refs[0]),
    ["swebench/older:latest"],
  );
  assert.equal(result.candidates.length, 2);
});

test("a repository used by a container is never removed", () => {
  const inUse = image("a", 30 * DAY);
  const result = plan([inUse, image("b", 1 * DAY)], { maxImages: 0 }, { inUseImageIds: [inUse.id] });
  assert.deepEqual(result.remove.map((item) => item.image.id), [image("b", 1 * DAY).id]);
  assert.equal(result.protectedImages[0].reason, "in_use");
});

test("images younger than the grace window survive count pressure", () => {
  const recent = image("b", 5 * 60 * 1000);
  const result = plan([image("a", 2 * DAY), recent], { minAgeMs: HOUR, maxImages: 0 });
  assert.deepEqual(result.remove.map((item) => item.image.id), [image("a", 2 * DAY).id]);
  assert.equal(result.protectedImages[0].reason, "recent");
  assert.equal(result.protectedImages[0].image.id, recent.id);
});

test("oldest removable images are trimmed to maxImages", () => {
  const images = [image("a", 5 * DAY), image("b", 4 * DAY), image("c", 3 * DAY), image("d", 2 * DAY)];
  const result = plan(images, { maxImages: 2 });
  assert.deepEqual(
    result.remove.map((item) => item.image.refs[0]),
    ["swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest", "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"],
  );
  assert.deepEqual(
    result.remove.map((item) => item.image.id),
    [images[0].id, images[1].id],
  );
  assert.deepEqual(
    result.keep.filter((item) => item.reason === "retained").map((item) => item.image.id),
    [images[2].id, images[3].id],
  );
});

test("images older than maxAge are removed regardless of count", () => {
  const result = plan([image("old", 8 * DAY), image("new", 2 * DAY)], { maxImages: 10, maxAgeMs: 7 * DAY });
  assert.deepEqual(result.remove.map((item) => item.image.id), [image("old", 8 * DAY).id]);
  assert.equal(result.remove[0].reason, "max_age");
});

test("disk pressure removes oldest images until the low watermark", () => {
  const images = [1, 2, 3, 4, 5].map((index) => image(`img${index}`, index * HOUR, { size: 100 }));
  // 900/1000 used, high=80, low=60 => need 300 bytes => three 100-byte images.
  const result = plan(images, { maxImages: 10, highWatermarkPercent: 80, lowWatermarkPercent: 60 }, { df: df(90, { total: 1000 }) });
  assert.equal(result.pressure, true);
  assert.equal(result.remove.length, 3);
  assert.deepEqual(
    result.remove.map((item) => item.image.id),
    images.slice(2).reverse().map((item) => item.id),
  );
  assert.ok(result.remove.every((item) => item.reason === "watermark"));
  assert.equal(result.watermarkShortfallBytes, 0);
});

test("pressure uses the short grace window instead of the normal one", () => {
  const freshButNotInUse = image("a", 5 * 60 * 1000, { size: 500 });
  const result = plan(
    [freshButNotInUse],
    {
      minAgeMs: HOUR,
      pressureMinAgeMs: 2 * 60 * 1000,
      maxImages: 10,
      highWatermarkPercent: 80,
      lowWatermarkPercent: 60,
    },
    { df: df(90) },
  );
  assert.deepEqual(result.remove.map((item) => item.image.id), [freshButNotInUse.id]);
});

test("below the high watermark no disk eviction happens", () => {
  const images = [image("a", 2 * HOUR), image("b", 1 * HOUR)];
  const result = plan(images, { maxImages: 10, highWatermarkPercent: 80 }, { df: df(79) });
  assert.equal(result.pressure, false);
  assert.equal(result.remove.length, 0);
});

test("in-use images are excluded from disk eviction and the count", () => {
  const images = [image("a", 2 * HOUR, { size: 500 }), image("b", 1 * HOUR, { size: 500 })];
  const result = plan(
    images,
    { maxImages: 0, highWatermarkPercent: 80, lowWatermarkPercent: 60 },
    { df: df(90), inUseImageIds: [images[0].id] },
  );
  assert.deepEqual(result.remove.map((item) => item.image.id), [images[1].id]);
  assert.equal(result.protectedImages[0].image.id, images[0].id);
});

test("unknown creation time is treated as recent, not as ancient", () => {
  const result = plan([image("a", 0, { created: "not-a-date" })], { maxImages: 0, minAgeMs: 0 });
  assert.equal(result.remove.length, 0);
  assert.equal(result.protectedImages[0].reason, "unknown_age");
});

test("repositoryOfRef strips digest and tag but keeps a registry port", () => {
  assert.equal(repositoryOfRef("swebench/x:latest"), "swebench/x");
  assert.equal(repositoryOfRef("swebench/x@sha256:" + "a".repeat(64)), "swebench/x");
  assert.equal(repositoryOfRef("registry.example.com:5000/ns/app:1.0"), "registry.example.com:5000/ns/app");
  assert.equal(repositoryOfRef("<none>:<none>"), "<none>");
  assert.equal(repositoryOfRef(""), null);
});

test("matchesRepository supports globs and default swebench scope", () => {
  assert.equal(matchesRepository("swebench/foo", ["swebench/*"]), true);
  assert.equal(matchesRepository("swebench", ["swebench/*"]), false);
  assert.equal(matchesRepository("other/foo", ["swebench/*"]), false);
  assert.equal(matchesRepository("dataset/acme", ["swebench/*", "dataset/*"]), true);
  assert.equal(matchesRepository("<none>", ["swebench/*"]), false);
});

test("parseDf reads the portable 1024-block layout", () => {
  const parsed = parseDf(
    "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/vdb 100000 90000 10000 90% /data\n",
  );
  assert.deepEqual(parsed, {
    totalBytes: 100_000 * 1024,
    usedBytes: 90_000 * 1024,
    availableBytes: 10_000 * 1024,
    usedPercent: 90,
  });
  assert.equal(parseDf("garbage"), null);
});

/**
 * Fake command runner for the orchestration tests. It mirrors the small
 * subset of Docker output the module consumes.
 */
function fakeRun({ images, containers = [], dfOutput = "", rmFailures = new Set() }) {
  const calls = [];
  const state = images.map((item) => ({ ...item }));
  const run = async (command, args = []) => {
    calls.push([command, ...args]);
    const ok = (stdout = "") => ({ status: 0, stdout, stderr: "", error: null });
    if (command === "df") return ok(dfOutput);
    if (command === "docker" && args[0] === "ps") return ok(containers.map((item) => `${item.id}\n`).join(""));
    if (command === "docker" && args[0] === "inspect") {
      const containerId = args[args.length - 1];
      const container = containers.find((item) => item.id === containerId);
      return container ? ok(`${container.image}\n`) : { status: 1, stdout: "", stderr: "no such container", error: null };
    }
    if (command === "docker" && args[0] === "image" && args[1] === "ls") {
      return ok(state.map((item) => `${item.Id}\n`).join(""));
    }
    if (command === "docker" && args[0] === "image" && args[1] === "inspect") {
      const ids = args.slice(2);
      return ok(JSON.stringify(state.filter((item) => ids.includes(item.Id))));
    }
    if (command === "docker" && args[0] === "image" && args[1] === "rm") {
      const id = args[2];
      if (rmFailures.has(id)) return { status: 1, stdout: "", stderr: "conflict", error: null };
      const index = state.findIndex((item) => item.Id === id);
      if (index >= 0) state.splice(index, 1);
      return ok();
    }
    return { status: 1, stdout: "", stderr: `unexpected: ${command} ${args.join(" ")}`, error: null };
  };
  return { run, calls, state };
}

function inspectImage(id, createdAt, size = 1_000, ref = "swebench/x:latest") {
  return { Id: `sha256:${id}`, RepoTags: [ref], Created: createdAt, Size: size };
}

test("orchestration protects containers, applies count and reports df", async () => {
  const images = [
    inspectImage("a", iso(3 * DAY), 100),
    inspectImage("b", iso(2 * DAY), 100),
    inspectImage("c", iso(DAY), 100),
    { Id: "sha256:app", RepoTags: ["registry.example.com/app:1"], Created: iso(10 * DAY), Size: 500 },
  ];
  const { run } = fakeRun({ images, dfOutput: "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/vdb 1000 500 500 50% /data\n" });
  const result = await collectImageCacheGc({
    run,
    now: NOW,
    options: { dfPath: root, minAgeMs: 0, maxAgeMs: 30 * DAY, maxImages: 1 },
  });
  assert.equal(result.ok, true);
  assert.equal(result.plan.candidates.length, 3);
  assert.deepEqual(result.removed.map((item) => item.image.id), ["sha256:a", "sha256:b"]);
  assert.equal(result.freedBytes, 200);
  assert.equal(result.dfBefore.usedPercent, 50);
  const summary = summarizeImageCacheGc(result);
  assert.equal(summary.removed, 2);
  assert.equal(summary.candidates, 3);
  assert.equal(summary.ok, true);
});

test("orchestration keeps an in-use image and continues after a failed removal", async () => {
  const images = [inspectImage("a", iso(3 * DAY), 100), inspectImage("b", iso(2 * DAY), 100), inspectImage("c", iso(DAY), 100)];
  const { run } = fakeRun({
    images,
    containers: [{ id: "container-a", image: "sha256:a" }],
    dfOutput: "",
    rmFailures: new Set(["sha256:b"]),
  });
  const result = await collectImageCacheGc({
    run,
    now: NOW,
    options: { dfPath: root, minAgeMs: 0, maxAgeMs: 30 * DAY, maxImages: 0 },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.removed.map((item) => item.image.id), ["sha256:c"]);
  assert.deepEqual(result.failed.map((item) => item.image.id), ["sha256:b"]);
  assert.equal(result.dfBefore, null);
  assert.equal(summarizeImageCacheGc(result).failed, 1);
});

test("an uninspectable container aborts cleanup without removing anything", async () => {
  const images = [inspectImage("a", iso(3 * DAY))];
  const run = async (command, args = []) => {
    if (command === "df") return { status: 0, stdout: "", stderr: "", error: null };
    if (command === "docker" && args[0] === "ps") return { status: 0, stdout: "gone\n", stderr: "", error: null };
    if (command === "docker" && args[0] === "inspect") return { status: 1, stdout: "", stderr: "no such object", error: null };
    return { status: 0, stdout: "", stderr: "", error: null };
  };
  const result = await collectImageCacheGc({ run, now: NOW, options: { dfPath: root, minAgeMs: 0 } });
  assert.equal(result.ok, false);
  assert.match(result.error, /docker inspect gone failed/);
  assert.equal(result.removed.length, 0);
});

test("dry run plans removals without calling docker image rm", async () => {
  const images = [inspectImage("a", iso(3 * DAY)), inspectImage("b", iso(2 * DAY))];
  const { run, calls } = fakeRun({ images });
  const lines = [];
  const result = await collectImageCacheGc({
    run,
    now: NOW,
    dryRun: true,
    log: (line) => lines.push(line),
    options: { dfPath: root, minAgeMs: 0, maxAgeMs: 30 * DAY, maxImages: 1 },
  });
  assert.equal(result.ok, true);
  assert.equal(result.plan.remove.length, 1);
  assert.equal(result.removed.length, 0);
  assert.equal(calls.some(([command, ...args]) => command === "docker" && args[0] === "image" && args[1] === "rm"), false);
  assert.equal(summarizeImageCacheGc(result).dry_run, true);
  assert.match(lines.join("\n"), /would remove swebench\/x:latest/);
});

test("environment variables configure the CLI without flags", () => {
  const { options } = parseArgs([], {
    RUNNER_IMAGE_GC_DF_PATH: "/mnt/data",
    RUNNER_IMAGE_GC_REPOSITORIES: "swebench/*,dataset/*",
    RUNNER_IMAGE_GC_MIN_AGE_SECONDS: "60",
    RUNNER_IMAGE_GC_PRESSURE_MIN_AGE_SECONDS: "5",
    RUNNER_IMAGE_GC_MAX_IMAGES: "3",
    RUNNER_IMAGE_GC_MAX_AGE_SECONDS: "120",
    RUNNER_IMAGE_GC_HIGH_WATERMARK_PERCENT: "90",
    RUNNER_IMAGE_GC_LOW_WATERMARK_PERCENT: "70",
  });
  assert.equal(options.dfPath, "/mnt/data");
  assert.deepEqual(options.repositoryPatterns, ["swebench/*", "dataset/*"]);
  assert.equal(options.minAgeMs, 60_000);
  assert.equal(options.pressureMinAgeMs, 5_000);
  assert.equal(options.maxImages, 3);
  assert.equal(options.maxAgeMs, 120_000);
  assert.equal(options.highWatermarkPercent, 90);
  assert.equal(options.lowWatermarkPercent, 70);
});

const FAKE_DOCKER = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const state = process.env.FAKE_DOCKER_STATE;
const read = (name, fallback = "") => {
  try { return fs.readFileSync(path.join(state, name), "utf8"); } catch { return fallback; }
};
const write = (name, text) => fs.writeFileSync(path.join(state, name), text);
const images = () => JSON.parse(read("images.json", "[]"));
const argv = process.argv.slice(2);
if (argv[0] === "image" && argv[1] === "ls") {
  process.stdout.write(images().map((item) => item.Id).join("\\n") + (images().length ? "\\n" : ""));
  process.exit(0);
}
if (argv[0] === "image" && argv[1] === "inspect") {
  const ids = argv.slice(2);
  process.stdout.write(JSON.stringify(images().filter((item) => ids.includes(item.Id))));
  process.exit(0);
}
if (argv[0] === "image" && argv[1] === "rm") {
  const id = argv[2];
  const current = images();
  const kept = current.filter((item) => item.Id !== id);
  if (kept.length === current.length) { process.stderr.write("no such image"); process.exit(1); }
  write("images.json", JSON.stringify(kept));
  write("removed.txt", read("removed.txt") + id + "\\n");
  process.exit(0);
}
if (argv[0] === "ps") {
  process.stdout.write(read("containers.txt"));
  process.exit(0);
}
if (argv[0] === "inspect" && argv[1] === "--format") {
  const cid = argv[3];
  for (const line of read("containers.txt").split("\\n")) {
    const [id, image] = line.split("|");
    if (id === cid) { process.stdout.write(image + "\\n"); process.exit(0); }
  }
  process.exit(1);
}
if (argv[0] === "df") {
  process.stdout.write(read("df.txt"));
  process.exit(0);
}
process.stderr.write("unexpected docker invocation: " + argv.join(" "));
process.exit(1);
`;

test("CLI removes bounded images, records the summary and is idempotent", () => {
  const dir = mkdtempSync(join(tmpdir(), "image-cache-gc-cli-"));
  const bin = join(dir, "bin");
  const state = join(dir, "state");
  mkdirSync(bin);
  mkdirSync(state);
  const docker = join(bin, "docker");
  writeFileSync(docker, FAKE_DOCKER);
  chmodSync(docker, 0o755);
  writeFileSync(
    join(state, "images.json"),
    JSON.stringify([
      inspectImage("a", iso(3 * DAY), 1000),
      inspectImage("b", iso(2 * DAY), 1000),
      inspectImage("c", iso(DAY), 1000),
      { Id: "sha256:app", RepoTags: ["registry.example.com/app:1"], Created: iso(10 * DAY), Size: 5000 },
    ]),
  );
  writeFileSync(join(state, "containers.txt"), "");
  writeFileSync(
    join(state, "df.txt"),
    "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/vdb 100000 50000 50000 50% /data\n",
  );
  const record = join(dir, "summary.json");
  const baseEnv = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    FAKE_DOCKER_STATE: state,
  };
  const runCli = (args) =>
    spawnSync(process.execPath, [join(root, "runner", "scripts", "image-cache-gc.mjs"), ...args], {
      encoding: "utf8",
      env: baseEnv,
    });

  const args = [
    "--df-path", dir,
    "--max-images", "1",
    "--min-age-seconds", "0",
    "--max-age-seconds", String(30 * 24 * 3600),
    "--record-path", record,
  ];
  const first = runCli(args);
  assert.equal(first.status, 0, first.stderr);
  const removed = readFileSync(join(state, "removed.txt"), "utf8").trim().split("\n").filter(Boolean);
  assert.deepEqual(removed, ["sha256:a", "sha256:b"]);
  const summary = JSON.parse(readFileSync(record, "utf8"));
  assert.equal(summary.candidates, 3);
  assert.equal(summary.removed, 2);
  assert.equal(summary.failed, 0);
  assert.equal(summary.freed_bytes, 2000);
  assert.equal(summary.df_path, dir);

  const second = runCli(args);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.parse(readFileSync(record, "utf8")).removed, 0);

  const dry = runCli([...args, "--dry-run"]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /dry_run=true/);
});

test("CLI rejects inconsistent watermark arguments", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(root, "runner", "scripts", "image-cache-gc.mjs"), "--high-watermark-percent", "60", "--low-watermark-percent", "80"],
    { encoding: "utf8" },
  );
  assert.equal(status, 2);
  assert.match(stderr, /low-watermark-percent/);
});

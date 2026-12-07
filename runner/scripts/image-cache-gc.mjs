#!/usr/bin/env node
/**
 * CLI entry for the fixed runner's bounded dataset-image cleanup (issue #496).
 *
 * Run after a case on the fixed shard and from the periodic
 * `.github/workflows/image-cache-gc.yml` schedule. It is safe to run while
 * other cases execute: in-use images and images inside the grace window are
 * never removed.
 *
 * Exit codes: 0 when the plan was collected (even if individual `docker image
 * rm` calls failed, which is reported), 1 when the host could not be inspected
 * safely, 2 for invalid arguments. Callers treat cleanup as best effort.
 */

import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  DEFAULT_OPTIONS,
  collectImageCacheGc,
  summarizeImageCacheGc,
} from "../lib/image-cache-gc.mjs";

const HELP = `Usage: node runner/scripts/image-cache-gc.mjs [options]

Options:
  --dry-run                         plan only; do not remove images
  --df-path <path>                  data disk to watch (default: /data)
  --repository <glob>               dataset repository glob (repeatable; default: swebench/*)
  --min-age-seconds <n>             keep images younger than this at normal pressure (default: 3600)
  --pressure-min-age-seconds <n>    keep-younger grace when above the high watermark (default: 120)
  --max-images <n>                  max removable dataset images to retain (default: 12)
  --max-age-seconds <n>             remove images older than this (default: 604800)
  --high-watermark-percent <n>      disk usage that triggers watermark cleanup (default: 80)
  --low-watermark-percent <n>       watermark cleanup target (default: 65)
  --record-path <file>              also write the JSON summary to this file
  -h, --help                        show this help

Environment (flag wins):
  RUNNER_IMAGE_GC_DF_PATH, RUNNER_IMAGE_GC_REPOSITORIES,
  RUNNER_IMAGE_GC_MIN_AGE_SECONDS, RUNNER_IMAGE_GC_PRESSURE_MIN_AGE_SECONDS,
  RUNNER_IMAGE_GC_MAX_IMAGES, RUNNER_IMAGE_GC_MAX_AGE_SECONDS,
  RUNNER_IMAGE_GC_HIGH_WATERMARK_PERCENT, RUNNER_IMAGE_GC_LOW_WATERMARK_PERCENT
`;

function envNumber(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function parseArgs(argv, env = process.env) {
  const options = {
    dryRun: false,
    recordPath: null,
    dfPath: env.RUNNER_IMAGE_GC_DF_PATH || DEFAULT_OPTIONS.dfPath,
    repositoryPatterns: env.RUNNER_IMAGE_GC_REPOSITORIES
      ? env.RUNNER_IMAGE_GC_REPOSITORIES.split(",")
      : [...DEFAULT_OPTIONS.repositoryPatterns],
    minAgeMs: envNumber(env, "RUNNER_IMAGE_GC_MIN_AGE_SECONDS", DEFAULT_OPTIONS.minAgeMs / 1000) * 1000,
    pressureMinAgeMs:
      envNumber(env, "RUNNER_IMAGE_GC_PRESSURE_MIN_AGE_SECONDS", DEFAULT_OPTIONS.pressureMinAgeMs / 1000) * 1000,
    maxImages: envNumber(env, "RUNNER_IMAGE_GC_MAX_IMAGES", DEFAULT_OPTIONS.maxImages),
    maxAgeMs: envNumber(env, "RUNNER_IMAGE_GC_MAX_AGE_SECONDS", DEFAULT_OPTIONS.maxAgeMs / 1000) * 1000,
    highWatermarkPercent: envNumber(
      env,
      "RUNNER_IMAGE_GC_HIGH_WATERMARK_PERCENT",
      DEFAULT_OPTIONS.highWatermarkPercent,
    ),
    lowWatermarkPercent: envNumber(
      env,
      "RUNNER_IMAGE_GC_LOW_WATERMARK_PERCENT",
      DEFAULT_OPTIONS.lowWatermarkPercent,
    ),
  };
  const repositories = [];
  let help = false;

  const readValue = (index, flag) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} 需要一个参数`);
    return value;
  };
  const readNumber = (index, flag) => {
    const value = Number(readValue(index, flag));
    if (!Number.isFinite(value) || value < 0) throw new Error(`${flag} 需要非负数`);
    return value;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--df-path":
        options.dfPath = readValue(index, arg);
        index += 1;
        break;
      case "--repository":
        repositories.push(readValue(index, arg));
        index += 1;
        break;
      case "--min-age-seconds":
        options.minAgeMs = readNumber(index, arg) * 1000;
        index += 1;
        break;
      case "--pressure-min-age-seconds":
        options.pressureMinAgeMs = readNumber(index, arg) * 1000;
        index += 1;
        break;
      case "--max-images":
        options.maxImages = readNumber(index, arg);
        index += 1;
        break;
      case "--max-age-seconds":
        options.maxAgeMs = readNumber(index, arg) * 1000;
        index += 1;
        break;
      case "--high-watermark-percent":
        options.highWatermarkPercent = readNumber(index, arg);
        index += 1;
        break;
      case "--low-watermark-percent":
        options.lowWatermarkPercent = readNumber(index, arg);
        index += 1;
        break;
      case "--record-path":
        options.recordPath = readValue(index, arg);
        index += 1;
        break;
      case "-h":
      case "--help":
        help = true;
        break;
      default:
        throw new Error(`未知参数：${arg}`);
    }
  }

  if (repositories.length > 0) options.repositoryPatterns = repositories;
  options.repositoryPatterns = options.repositoryPatterns.map((item) => String(item).trim()).filter(Boolean);
  if (options.repositoryPatterns.length === 0) options.repositoryPatterns = [...DEFAULT_OPTIONS.repositoryPatterns];
  if (options.highWatermarkPercent <= 0 || options.highWatermarkPercent > 100) {
    throw new Error("--high-watermark-percent 必须在 1..100");
  }
  if (options.lowWatermarkPercent <= 0 || options.lowWatermarkPercent > 100) {
    throw new Error("--low-watermark-percent 必须在 1..100");
  }
  if (options.lowWatermarkPercent >= options.highWatermarkPercent) {
    throw new Error("--low-watermark-percent 必须小于 --high-watermark-percent");
  }
  return { options, dryRun: options.dryRun, recordPath: options.recordPath, help };
}

function bytes(value) {
  if (!Number.isFinite(value) || value <= 0) return "0B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)}${units[unit]}`;
}

function percent(value) {
  return Number.isFinite(value) ? `${value}%` : "unknown";
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  let parsed;
  try {
    parsed = parseArgs(argv, env);
  } catch (error) {
    console.error(`image-cache-gc: ${error.message}`);
    return 2;
  }
  if (parsed.help) {
    console.log(HELP);
    return 0;
  }

  const { options, dryRun, recordPath } = parsed;
  const log = (line) => console.log(line);
  const result = await collectImageCacheGc({ options, dryRun, log });
  const summary = summarizeImageCacheGc(result);
  const before = result.dfBefore;
  const after = result.dfAfter;
  console.log(
    `image-cache-gc: candidates=${summary.candidates} kept=${summary.retained} ` +
      `removed=${summary.removed} failed=${summary.failed} freed=${bytes(result.freedBytes)} ` +
      `df=${result.dfPath} ${percent(before?.usedPercent)}->${percent(after?.usedPercent)}` +
      `${summary.pressure ? " pressure=true" : ""}${dryRun ? " dry_run=true" : ""}`,
  );
  console.log(JSON.stringify(summary));

  if (recordPath) {
    try {
      writeFileSync(recordPath, `${JSON.stringify(summary, null, 2)}\n`);
    } catch (error) {
      console.error(`image-cache-gc: could not write ${recordPath}: ${error.message}`);
    }
  }
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}

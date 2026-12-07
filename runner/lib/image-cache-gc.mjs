/**
 * Bounded cleanup for the fixed runner's dataset image cache (issue #496).
 *
 * The fixed runner deliberately keeps SWE-bench images in the host Docker so a
 * fixed-pool evaluation does not re-download multi-GB tarballs for every case.
 * Nothing used to bound that cache: one 100-case fixed run loaded 44 images
 * (~70 GiB) and filled the 79 GiB `/data` disk, so the scheduler worker could
 * no longer write its heartbeat.
 *
 * The OSS image tarball remains the only durable cache; deleting a host image
 * is safe because `runner/lib/image-tarball.mjs` downloads and loads it again
 * on the next case. This module only decides which local images may be
 * dropped and never touches the durable object store.
 *
 * Retention is intentionally conservative:
 *
 * - images referenced by any container (`docker ps -a`) are never removed;
 * - images younger than the grace window are kept so a case that just loaded
 *   an image is not raced by a cleanup step from a sibling job;
 * - when the configured data disk is above the high watermark the grace window
 *   shrinks and the oldest removable images are deleted until the low
 *   watermark is reached;
 * - beyond that, images older than the maximum age are removed, and the
 *   remaining cache is capped at a maximum count.
 *
 * All failures are reported, never thrown into the evaluation path: a cleanup
 * problem must not fail a case.
 */

import { existsSync } from "node:fs";

import { runCommand } from "./run-command.mjs";

/** Default dataset repositories. Private/other datasets can extend this list. */
export const DEFAULT_REPOSITORY_PATTERNS = ["swebench/*"];

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_OPTIONS = Object.freeze({
  repositoryPatterns: DEFAULT_REPOSITORY_PATTERNS,
  minAgeMs: HOUR_MS,
  pressureMinAgeMs: 2 * 60 * 1000,
  maxImages: 12,
  maxAgeMs: 7 * DAY_MS,
  highWatermarkPercent: 80,
  lowWatermarkPercent: 65,
  dfPath: "/data",
});

const INSPECT_CHUNK = 50;
const DOCKER_TIMEOUT_MS = 120_000;
const DOCKER_MAX_BUFFER = 16 * 1024 * 1024;
const DF_TIMEOUT_MS = 15_000;

function asPositiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function asPercent(value, fallback) {
  const number = asPositiveNumber(value, fallback);
  return number <= 100 ? number : fallback;
}

function normalizePatterns(value) {
  const list = Array.isArray(value) ? value : String(value ?? "").split(",");
  const patterns = list.map((item) => String(item ?? "").trim()).filter(Boolean);
  return patterns.length > 0 ? patterns : [...DEFAULT_REPOSITORY_PATTERNS];
}

function chunk(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

/** The cache is keyed by image id, so strip the algorithm prefix once. */
export function normalizeImageId(value) {
  return String(value ?? "").trim().replace(/^sha256:/i, "");
}

/** Deploy-time helpers use 12-character ids; compare every accepted spelling. */
export function imageIdVariants(value) {
  const normalized = normalizeImageId(value);
  const variants = new Set();
  if (!normalized) return variants;
  variants.add(normalized);
  variants.add(`sha256:${normalized}`);
  if (normalized.length > 12) variants.add(normalized.slice(0, 12));
  return variants;
}

/**
 * Repository part of a Docker reference: drop the digest, then the tag (only
 * when the last colon is after the last slash, so a registry port survives).
 */
export function repositoryOfRef(value) {
  let reference = String(value ?? "").trim();
  if (!reference) return null;
  const digest = reference.indexOf("@");
  if (digest >= 0) reference = reference.slice(0, digest);
  const slash = reference.lastIndexOf("/");
  const colon = reference.lastIndexOf(":");
  if (colon > slash) reference = reference.slice(0, colon);
  return reference || null;
}

function globToRegExp(pattern) {
  const escaped = String(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

/** Match a repository against shell-style globs (only `*` is special). */
export function matchesRepository(repository, patterns) {
  const value = String(repository ?? "");
  if (!value || value === "<none>") return false;
  return normalizePatterns(patterns).some((pattern) => globToRegExp(pattern).test(value));
}

/** Parse `df -Pk <path>` output into byte counts and a usage percentage. */
export function parseDf(output) {
  const lines = String(output ?? "")
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);
  if (lines.length < 2) return null;
  const columns = lines[lines.length - 1].trim().split(/\s+/);
  const totalBlocks = Number(columns[1]);
  const usedBlocks = Number(columns[2]);
  const availableBlocks = Number(columns[3]);
  const usedPercent = Number(String(columns[4] ?? "").replace("%", ""));
  if (![totalBlocks, usedBlocks, availableBlocks, usedPercent].every(Number.isFinite)) return null;
  return {
    totalBytes: totalBlocks * 1024,
    usedBytes: usedBlocks * 1024,
    availableBytes: availableBlocks * 1024,
    usedPercent,
  };
}

function normalizeImage(image) {
  const id = String(image?.id ?? image?.Id ?? "");
  const refs = (image?.refs ?? image?.RepoTags ?? [])
    .map((ref) => String(ref ?? "").trim())
    .filter((ref) => ref && ref !== "<none>:<none>");
  const createdAtValue = image?.createdAt ?? image?.Created;
  const createdAtMs = createdAtValue instanceof Date ? createdAtValue.getTime() : Date.parse(createdAtValue);
  const sizeBytes = Number(image?.sizeBytes ?? image?.Size ?? 0);
  return {
    id,
    refs,
    repositories: [...new Set(refs.map(repositoryOfRef).filter(Boolean))],
    createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0,
    sizeBytes: Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : 0,
  };
}

function optionsWithDefaults(options = {}) {
  return {
    repositoryPatterns: normalizePatterns(options.repositoryPatterns ?? DEFAULT_OPTIONS.repositoryPatterns),
    minAgeMs: asPositiveNumber(options.minAgeMs, DEFAULT_OPTIONS.minAgeMs),
    pressureMinAgeMs: asPositiveNumber(options.pressureMinAgeMs, DEFAULT_OPTIONS.pressureMinAgeMs),
    maxImages: Math.floor(asPositiveNumber(options.maxImages, DEFAULT_OPTIONS.maxImages)),
    maxAgeMs: asPositiveNumber(options.maxAgeMs, DEFAULT_OPTIONS.maxAgeMs),
    highWatermarkPercent: asPercent(options.highWatermarkPercent, DEFAULT_OPTIONS.highWatermarkPercent),
    lowWatermarkPercent: asPercent(options.lowWatermarkPercent, DEFAULT_OPTIONS.lowWatermarkPercent),
    dfPath: String(options.dfPath ?? DEFAULT_OPTIONS.dfPath),
  };
}

function displayRef(image) {
  return image.refs[0] ?? image.id;
}

/**
 * Pure retention decision used by the CLI and pinned by the unit tests.
 *
 * @param {{
 *   images: Array<{id: string, refs?: string[], repositories?: string[], createdAt?: string|Date, createdAtMs?: number, sizeBytes?: number}>,
 *   inUseImageIds?: Iterable<string>,
 *   df?: {usedPercent: number, totalBytes: number, usedBytes: number}|null,
 *   options?: object,
 *   now?: number,
 * }} input
 * @returns {{
 *   candidates: Array<object>,
 *   protectedImages: Array<{image: object, reason: string}>,
 *   remove: Array<{image: object, reason: string}>,
 *   keep: Array<{image: object, reason: string}>,
 *   pressure: boolean,
 *   graceMs: number,
 *   targetUsedBytes: number|null,
 *   plannedFreedBytes: number,
 * }}
 */
export function planImageCacheGc({ images, inUseImageIds = [], df = null, options = {}, now = Date.now() } = {}) {
  const resolved = optionsWithDefaults(options);
  const inUse = new Set();
  for (const id of inUseImageIds) {
    for (const variant of imageIdVariants(id)) inUse.add(variant);
  }

  const candidates = (images ?? [])
    .map(normalizeImage)
    .filter((image) => image.repositories.some((repository) => matchesRepository(repository, resolved.repositoryPatterns)))
    .sort((left, right) => left.createdAtMs - right.createdAtMs || left.id.localeCompare(right.id));

  const disk = df && Number.isFinite(df.usedPercent) ? df : null;
  const pressure = Boolean(disk && disk.usedPercent >= resolved.highWatermarkPercent);
  const graceMs = pressure ? resolved.pressureMinAgeMs : resolved.minAgeMs;
  const targetUsedBytes =
    pressure && Number.isFinite(disk?.totalBytes)
      ? Math.max(0, (disk.totalBytes * resolved.lowWatermarkPercent) / 100)
      : null;

  const protectedImages = [];
  const remaining = [];
  for (const image of candidates) {
    if ([...imageIdVariants(image.id)].some((variant) => inUse.has(variant))) {
      protectedImages.push({ image, reason: "in_use" });
      continue;
    }
    // An unreadable creation time cannot prove the image is expired, so it is
    // treated as protected rather than as ancient.
    if (image.createdAtMs <= 0) {
      protectedImages.push({ image, reason: "unknown_age" });
      continue;
    }
    const ageMs = Math.max(0, now - image.createdAtMs);
    if (ageMs < graceMs) {
      protectedImages.push({ image, reason: "recent" });
      continue;
    }
    remaining.push({ image, ageMs });
  }

  const remove = new Map();
  const addRemoval = (entry, reason) => {
    if (!remove.has(entry.image.id)) remove.set(entry.image.id, { image: entry.image, reason });
  };

  // 1. Age: anything older than the retention window goes.
  for (const entry of remaining) {
    if (entry.ageMs > resolved.maxAgeMs) addRemoval(entry, "max_age");
  }

  // 2. Disk watermark: delete oldest first until the estimated usage reaches
  //    the low watermark. Shared layers mean the estimate can overshoot or
  //    undershoot, so the post-run df is the authoritative observation.
  let plannedFreedBytes = [...remove.values()].reduce((total, item) => total + item.image.sizeBytes, 0);
  let watermarkShortfallBytes = 0;
  if (pressure && targetUsedBytes !== null) {
    const needBytes = Math.max(0, disk.usedBytes - targetUsedBytes);
    if (plannedFreedBytes < needBytes) {
      for (const entry of remaining) {
        if (plannedFreedBytes >= needBytes) break;
        if (remove.has(entry.image.id)) continue;
        addRemoval(entry, "watermark");
        plannedFreedBytes += entry.image.sizeBytes;
      }
    }
    watermarkShortfallBytes = Math.max(0, needBytes - plannedFreedBytes);
  }

  // 3. Count: keep only the newest `maxImages` removable images. Images
  //    protected by in-use/recent do not count because they cannot be deleted.
  const survivors = remaining.filter((entry) => !remove.has(entry.image.id));
  const maxImages = Math.max(0, resolved.maxImages);
  const excess = Math.max(0, survivors.length - maxImages);
  for (const entry of survivors.slice(0, excess)) addRemoval(entry, "max_count");

  plannedFreedBytes = [...remove.values()].reduce((total, item) => total + item.image.sizeBytes, 0);
  const keep = [...protectedImages];
  for (const entry of remaining) {
    if (!remove.has(entry.image.id)) keep.push({ image: entry.image, reason: "retained" });
  }
  keep.sort((left, right) => left.image.createdAtMs - right.image.createdAtMs);

  return {
    candidates,
    protectedImages,
    remove: [...remove.values()],
    keep,
    pressure,
    graceMs,
    targetUsedBytes,
    watermarkShortfallBytes,
    plannedFreedBytes,
  };
}

async function readDf(run, path) {
  const result = await run("df", ["-Pk", path], { timeout: DF_TIMEOUT_MS, maxBuffer: 1024 * 1024 });
  if (result?.status !== 0 || result?.error) return null;
  return parseDf(result.stdout);
}

function resolveDfPath(path) {
  const candidate = String(path || DEFAULT_OPTIONS.dfPath);
  return existsSync(candidate) ? candidate : "/";
}

async function listContainerImages(run) {
  const listed = await run("docker", ["ps", "-aq", "--no-trunc"], {
    timeout: DOCKER_TIMEOUT_MS,
    maxBuffer: DOCKER_MAX_BUFFER,
  });
  if (listed?.status !== 0 || listed?.error) {
    throw new Error(`docker ps failed: ${(listed?.stderr || listed?.error?.message || "unknown error").trim()}`);
  }
  const containerIds = String(listed.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const imageIds = new Set();
  for (const containerId of containerIds) {
    const inspected = await run("docker", ["inspect", "--format", "{{.Image}}", containerId], {
      timeout: DOCKER_TIMEOUT_MS,
      maxBuffer: DOCKER_MAX_BUFFER,
    });
    if (inspected?.status !== 0 || inspected?.error) {
      // Without a trustworthy in-use set a cleanup must not guess.
      throw new Error(
        `docker inspect ${containerId} failed: ${(inspected?.stderr || inspected?.error?.message || "unknown error").trim()}`,
      );
    }
    for (const line of String(inspected.stdout ?? "").split(/\r?\n/)) {
      const imageId = line.trim();
      if (imageId) imageIds.add(imageId);
    }
  }
  return imageIds;
}

async function listImages(run) {
  const listed = await run("docker", ["image", "ls", "-aq", "--no-trunc"], {
    timeout: DOCKER_TIMEOUT_MS,
    maxBuffer: DOCKER_MAX_BUFFER,
  });
  if (listed?.status !== 0 || listed?.error) {
    throw new Error(`docker image ls failed: ${(listed?.stderr || listed?.error?.message || "unknown error").trim()}`);
  }
  const ids = [
    ...new Set(
      String(listed.stdout ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
  const images = [];
  for (const idsChunk of chunk(ids, INSPECT_CHUNK)) {
    const inspected = await run("docker", ["image", "inspect", ...idsChunk], {
      timeout: DOCKER_TIMEOUT_MS,
      maxBuffer: DOCKER_MAX_BUFFER,
    });
    if (inspected?.status !== 0 || inspected?.error) {
      throw new Error(
        `docker image inspect failed: ${(inspected?.stderr || inspected?.error?.message || "unknown error").trim()}`,
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(inspected.stdout || "[]");
    } catch (error) {
      throw new Error(`docker image inspect returned invalid JSON: ${error.message}`);
    }
    if (!Array.isArray(parsed)) throw new Error("docker image inspect did not return an array");
    for (const item of parsed) {
      images.push({
        id: item.Id,
        refs: item.RepoTags ?? [],
        createdAt: item.Created,
        sizeBytes: item.Size,
      });
    }
  }
  return images;
}

/**
 * Collect one bounded cleanup pass.
 *
 * @param {{
 *   run?: Function,
 *   now?: number,
 *   options?: object,
 *   dryRun?: boolean,
 *   log?: (line: string) => void,
 * }} [input]
 */
export async function collectImageCacheGc({ run = runCommand, now = Date.now(), options = {}, dryRun = false, log = () => {} } = {}) {
  const resolved = optionsWithDefaults(options);
  const startedAt = Date.now();
  const dfPath = resolveDfPath(resolved.dfPath);
  const dfBefore = await readDf(run, dfPath);

  let images;
  let inUseImageIds;
  try {
    images = await listImages(run);
    inUseImageIds = await listContainerImages(run);
  } catch (error) {
    return {
      ok: false,
      dryRun,
      dfPath,
      dfBefore,
      dfAfter: dfBefore,
      error: String(error?.message ?? error),
      plan: null,
      removed: [],
      failed: [],
      freedBytes: 0,
      elapsedMs: Date.now() - startedAt,
    };
  }

  const plan = planImageCacheGc({ images, inUseImageIds, df: dfBefore, options: resolved, now });
  const removed = [];
  const failed = [];
  if (dryRun) {
    for (const item of plan.remove) log(`image-cache-gc: would remove ${displayRef(item.image)} (${item.reason})`);
  } else {
    for (const item of plan.remove) {
      const ref = displayRef(item.image);
      const result = await run("docker", ["image", "rm", item.image.id], {
        timeout: DOCKER_TIMEOUT_MS,
        maxBuffer: DOCKER_MAX_BUFFER,
      });
      if (result?.status === 0 && !result?.error) {
        removed.push({ ...item, ref });
        log(`image-cache-gc: removed ${ref} (${item.reason})`);
      } else {
        const error = (result?.stderr || result?.error?.message || "unknown error").trim();
        failed.push({ ...item, ref, error });
        log(`image-cache-gc: could not remove ${ref}: ${error}`);
      }
    }
  }

  const dfAfter = dryRun ? dfBefore : await readDf(run, dfPath);
  const freedBytes = removed.reduce((total, item) => total + item.image.sizeBytes, 0);
  return {
    ok: true,
    dryRun,
    dfPath,
    dfBefore,
    dfAfter,
    plan,
    removed,
    failed,
    freedBytes,
    elapsedMs: Date.now() - startedAt,
  };
}

/** Compact one-line summary for console logs and the optional record file. */
export function summarizeImageCacheGc(result) {
  const plan = result.plan;
  return {
    ok: result.ok,
    dry_run: result.dryRun,
    df_path: result.dfPath,
    df_before: result.dfBefore,
    df_after: result.dfAfter,
    candidates: plan?.candidates.length ?? 0,
    protected_in_use: plan?.protectedImages.filter((item) => item.reason === "in_use").length ?? 0,
    protected_recent: plan?.protectedImages.filter((item) => item.reason === "recent").length ?? 0,
    protected_unknown_age: plan?.protectedImages.filter((item) => item.reason === "unknown_age").length ?? 0,
    retained: plan?.keep.length ?? 0,
    planned_removed: plan?.remove.length ?? 0,
    planned_freed_bytes: plan?.plannedFreedBytes ?? 0,
    removed: result.removed.length,
    failed: result.failed.length,
    freed_bytes: result.freedBytes,
    pressure: plan?.pressure ?? false,
    grace_seconds: plan ? Math.round(plan.graceMs / 1000) : null,
    watermark_shortfall_bytes: plan?.watermarkShortfallBytes ?? 0,
    elapsed_ms: result.elapsedMs,
    ...(result.error ? { error: result.error } : {}),
  };
}

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("deploy workflow builds immutable images and deploys over SSH", () => {
  const workflow = read(".github/workflows/deploy.yml");
  for (const expected of [
    "workflow_dispatch",
    "docker/build-push-action@v6",
    "docker/login-action@v3",
    "ACR_REGISTRY",
    "api@${{ needs.build.outputs.api_digest }}",
    "web@${{ needs.build.outputs.web_digest }}",
    "bash deploy/deploy.sh",
    "rm -rf /opt/ai-eval-platform/deploy",
    "readyz",
    "environment: production",
  ]) {
    assert.ok(workflow.includes(expected), `deploy workflow missing ${expected}`);
  }
  assert.equal(workflow.includes("set -x"), false);
});

test("backend CI runs pytest against PostgreSQL and an empty-database migration", () => {
  const workflow = read(".github/workflows/backend-ci.yml");
  for (const expected of [
    "postgres:16",
    "TEST_DATABASE_URL",
    "pytest",
    "CREATE DATABASE eval_migrate",
    "alembic upgrade head",
    "npm run build",
    "node --test tests/deploy/*.test.mjs",
  ]) {
    assert.ok(workflow.includes(expected), `backend CI missing ${expected}`);
  }
});

test("deploy script migrates before updating services and records the outcome", () => {
  const script = read("deploy/deploy.sh");
  assert.ok(script.includes("--profile tools run --rm migrate"));
  assert.ok(script.includes("up -d"));
  // M8 (#290): orphan removal would delete the running image-prep profile
  // services and any in-progress pull.
  assert.equal(script.includes("--remove-orphans"), false);
  assert.ok(script.includes("trap on_error ERR"));
  assert.ok(script.indexOf("--profile tools run --rm migrate") < script.indexOf("up -d"));
  assert.ok(script.includes("record_deployment succeeded"));
  assert.ok(script.includes("rollback.sh"));
  assert.equal(script.includes("set -x"), false);
});

test("rollback restores images without a database downgrade", () => {
  const script = read("deploy/rollback.sh");
  assert.ok(script.includes(".state/previous.env"));
  assert.ok(script.includes("up -d"));
  assert.equal(script.includes("--remove-orphans"), false);
  assert.equal(script.includes("alembic downgrade"), false);
  assert.equal(script.includes("record_deployment rolled_back"), true);
});

test("image-prep profile survives deploys and is isolated from the app network", () => {
  const compose = read("deploy/docker-compose.prod.yml");
  const dindStart = compose.indexOf("\n  image-prep-dind:");
  const workerStart = compose.indexOf("\n  image-prep:");
  const webStart = compose.indexOf("\n  web:");
  assert.ok(dindStart >= 0 && workerStart > dindStart && webStart > workerStart);
  const dind = compose.slice(dindStart, workerStart);
  const imagePrep = compose.slice(workerStart, webStart);
  for (const section of [dind, imagePrep]) {
    assert.ok(section.includes("restart: unless-stopped"), "image-prep services must restart");
  }
  // DinD joins only the dedicated network; the worker joins default + dedicated.
  assert.ok(dind.includes("networks:"));
  assert.ok(dind.includes("- image_prep_internal"));
  assert.equal(dind.includes("- default"), false);
  assert.ok(imagePrep.includes("- default"));
  assert.ok(imagePrep.includes("- image_prep_internal"));
  assert.ok(compose.includes("image_prep_internal:"));
  assert.ok(imagePrep.includes("DOCKER_HOST: tcp://image-prep-dind:2375"));
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_HEARTBEAT_TIMEOUT_SECONDS"));
  // M8 (#439): pull-layer parallelism and image-level concurrency are part of
  // the deployed image-prep contract, not only a code default. #481 moves the
  // DinD flags into a container-shell entrypoint so the optional registry
  // mirror flag is appended only when its variable is non-empty.
  assert.ok(
    dind.includes(
      "--max-concurrent-downloads=$${IMAGE_PREP_DIND_MAX_CONCURRENT_DOWNLOADS:-8}",
    ),
  );
  assert.ok(
    dind.includes(
      "IMAGE_PREP_DIND_REGISTRY_MIRROR: ${IMAGE_PREP_DIND_REGISTRY_MIRROR:-}",
    ),
    "DinD must expose the optional registry mirror knob",
  );
  assert.ok(
    dind.includes(
      '$${IMAGE_PREP_DIND_REGISTRY_MIRROR:+"--registry-mirror=$$IMAGE_PREP_DIND_REGISTRY_MIRROR"}',
    ),
    "the mirror flag must be appended only when the mirror is configured",
  );
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_CONCURRENCY: ${DATASET_IMAGE_PREP_CONCURRENCY:-2}"));
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_SOURCE_PROBE_ENABLED: ${DATASET_IMAGE_PREP_SOURCE_PROBE_ENABLED:-true}"));
  // #481 acceleration knobs: per-source pull budget, same-source retry,
  // circuit breaker cooldown and the live stage/ETA plumbing.
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_PULL_TIMEOUT_SECONDS: ${DATASET_IMAGE_PREP_PULL_TIMEOUT_SECONDS:-1800}"));
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_PULL_ATTEMPTS_PER_SOURCE: ${DATASET_IMAGE_PREP_PULL_ATTEMPTS_PER_SOURCE:-2}"));
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_SOURCE_FAILURE_THRESHOLD: ${DATASET_IMAGE_PREP_SOURCE_FAILURE_THRESHOLD:-2}"));
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_SOURCE_COOLDOWN_SECONDS: ${DATASET_IMAGE_PREP_SOURCE_COOLDOWN_SECONDS:-600}"));
  assert.ok(imagePrep.includes("DATASET_IMAGE_PREP_PROGRESS_INTERVAL_SECONDS: ${DATASET_IMAGE_PREP_PROGRESS_INTERVAL_SECONDS:-10}"));
});

test("deploy updates image-prep only when no preparation is actively claimed", () => {
  const script = read("deploy/deploy.sh");
  assert.ok(script.includes("stage_begin image_prep_residency"));
  // The active-claim probe must come before the update branch: a deploy must
  // not recreate the worker and kill an in-progress pull/upload.
  const activeCheck = script.indexOf("claimed_at IS NOT NULL");
  const startBranch = script.indexOf(
    "--profile image-prep up -d image-prep-dind image-prep",
  );
  assert.ok(activeCheck >= 0 && startBranch > activeCheck);
  assert.ok(script.includes("next_attempt_at > now()"));
  assert.ok(script.includes("DATASET_IMAGE_PREP_DATA_DIR"));
  assert.ok(script.includes("DATASET_IMAGE_PREP_MIN_FREE_BYTES"));
  assert.ok(
    script.indexOf("stage_begin health_check") <
      script.indexOf("stage_begin image_prep_residency"),
    "image-prep start should run after the API health check",
  );
});

test("production compose swaps object storage for OSS and keeps health checks", () => {
  const compose = read("deploy/docker-compose.prod.yml");
  for (const expected of [
    "image: ${API_IMAGE",
    "image: ${WEB_IMAGE",
    "postgres:",
    "redis:",
    "worker:",
    "web:",
    "migrate:",
    "depends_on:",
    "healthcheck:",
    "migrations/migrate_with_lock.py",
  ]) {
    assert.ok(compose.includes(expected), `prod compose missing ${expected}`);
  }
  assert.equal(compose.includes("minio"), false);
});

test("ECS deploy derives the ACR VPC endpoint for fast pulls", () => {
  const common = read("deploy/common.sh");
  assert.ok(common.includes("normalize_images"));
  assert.ok(common.includes("ACR_REGISTRY_VPC"));
  assert.ok(common.includes("docker login --username"));
});

test("deployment scripts contain no obvious secret logging", () => {
  for (const path of ["deploy/deploy.sh", "deploy/rollback.sh", "deploy/common.sh", "deploy/record-deployment.sh"]) {
    const text = read(path);
    assert.equal(text.includes("set -x"), false, `${path} enables xtrace`);
    for (const forbidden of ["echo $ACR_PASSWORD", "echo $ECS_SSH_KEY", "echo $ALIYUN_ACCESS_KEY_SECRET"]) {
      assert.equal(text.includes(forbidden), false, `${path} logs ${forbidden}`);
    }
  }
});

test("deployment record writes status, image digest and migration revision", () => {
  const script = read("backend/migrations/record_deployment.py");
  for (const expected of [
    "DEPLOY_STATUS",
    "DEPLOY_IMAGE_DIGEST",
    "DEPLOY_MIGRATION_REVISION",
    "INSERT INTO deployment",
    "detail_json",
  ]) {
    assert.ok(script.includes(expected), `record script missing ${expected}`);
  }
});

test("base production compose always keeps the VPC runner callback binding", () => {
  const compose = read("deploy/docker-compose.prod.yml");
  assert.ok(compose.includes('"127.0.0.1:8000:8000"'), "compose must keep the loopback binding");
  assert.ok(
    compose.includes('"${API_BIND_ADDRESS:?API_BIND_ADDRESS required in production}:8000:8000"'),
    "the base compose must require and publish the VPC callback address",
  );
  for (const expected of ["RUNNER_CALLBACK_BASE_URL", "RUNNER_SPOT_RUNNER_TARBALL_URL"]) {
    const mappings = compose.match(new RegExp(`^\\s+${expected}: \\$\\{${expected}`, "gm")) ?? [];
    assert.equal(mappings.length, 2, `compose should pass ${expected} to api and worker`);
  }
  for (const service of ["api", "worker"]) {
    const section = compose.slice(compose.indexOf(`\n  ${service}:`));
    const nextService = section.slice(1).search(/\n  [a-z][a-z0-9-]*:/);
    assert.ok(
      section.slice(0, nextService + 1).includes("restart: unless-stopped"),
      `${service} must restart after a crash`,
    );
  }
  assert.equal(
    existsSync(join(root, "deploy/docker-compose.vpc.yml")),
    false,
    "the optional VPC override must not come back",
  );

  const common = read("deploy/common.sh");
  assert.equal(common.includes("docker-compose.vpc.yml"), false);
  assert.ok(common.includes("API_BIND_ADDRESS"));
  assert.ok(common.includes("refusing to start an API that only listens on loopback"));

  const deploy = read("deploy/deploy.sh");
  assert.ok(
    deploy.includes('curl -fsS --max-time 5 "http://${API_BIND_ADDRESS}:8000/readyz"'),
    "deploy must probe the VPC callback address, not only loopback",
  );
  assert.ok(
    deploy.indexOf('curl -fsS --max-time 5 "http://${API_BIND_ADDRESS}:8000/readyz"') >
      deploy.indexOf("wait_ready 30"),
    "the VPC probe must run together with the health check",
  );

  const workflow = read(".github/workflows/deploy.yml");
  const writer = read("deploy/write-managed-env.sh");
  assert.ok(workflow.includes("secrets.API_BIND_ADDRESS"));
  assert.ok(workflow.includes("secrets.RUNNER_CALLBACK_BASE_URL"));
  assert.ok(workflow.includes("printf 'API_BIND_ADDRESS=%s\\n'"));
  assert.ok(workflow.includes("printf 'RUNNER_CALLBACK_BASE_URL=%s\\n'"));
  assert.ok(writer.includes("|API_BIND_ADDRESS|RUNNER_CALLBACK_BASE_URL|"));
  assert.ok(
    workflow.includes('callback_base_url="${RUNNER_CALLBACK_BASE_URL:-}"'),
    "callback base URL should accept an explicit override",
  );
  assert.ok(
    workflow.includes('callback_base_url="http://${API_BIND_ADDRESS}:8000"'),
    "callback base URL should be derived from API_BIND_ADDRESS",
  );
});

test("docker compose config renders both host bindings from the base file", (t) => {
  const version = spawnSync("docker", ["compose", "version"], { encoding: "utf8" });
  if (version.error?.code === "ENOENT" || version.status !== 0) {
    t.skip("docker compose is not installed in this environment");
    return;
  }
  const env = {
    ...process.env,
    API_IMAGE: "registry.example.test/api:pinned",
    WEB_IMAGE: "registry.example.test/web:pinned",
    POSTGRES_PASSWORD: "test-password",
    API_BIND_ADDRESS: "172.30.39.143",
  };
  const result = spawnSync(
    "docker",
    ["compose", "-f", "deploy/docker-compose.prod.yml", "config"],
    { cwd: root, env, encoding: "utf8" },
  );
  assert.equal(
    result.status,
    0,
    `docker compose config failed:\n${result.stderr || result.stdout}`,
  );
  assert.match(result.stdout, /host_ip:\s*127\.0\.0\.1/);
  assert.match(result.stdout, /host_ip:\s*172\.30\.39\.143/);
});

test("self-evolution public base URL falls back to ECS_HOST", () => {
  const workflow = read(".github/workflows/deploy.yml");
  assert.ok(
    workflow.includes('self_evo_public_base_url="${SELF_EVO_PUBLIC_BASE_URL:-}"'),
    "explicit SELF_EVO_PUBLIC_BASE_URL should win",
  );
  assert.ok(
    workflow.includes('self_evo_public_base_url="http://${ECS_HOST}:8080"'),
    "public base URL should fall back to the existing ECS_HOST",
  );
  assert.ok(
    workflow.includes('printf \'SELF_EVO_PUBLIC_BASE_URL=%s\\n\' "$self_evo_public_base_url"'),
    "the derived value must be written to the managed env",
  );
});

test("deploy pipeline caches the runner tarball and leaves the URL to the api proxy", () => {
  const workflow = read(".github/workflows/deploy.yml");
  assert.ok(workflow.includes("runner-cache:"), "missing runner-cache job");
  assert.ok(workflow.includes("scripts/cache-runner-tarball.py"), "missing cache script");
  assert.ok(workflow.includes("needs: [build, runner-cache, scripts-bundle]"), "deploy must depend on both cache jobs");
  assert.ok(
    !workflow.includes("needs.runner-cache.outputs.url"),
    "the deploy must not inject an expiring presigned cache URL",
  );
  assert.ok(
    workflow.includes("RUNNER_SPOT_RUNNER_TARBALL_URL: ${{ secrets.RUNNER_SPOT_RUNNER_TARBALL_URL }}"),
    "the explicit external-mirror override is the only remaining URL source",
  );
  assert.ok(
    workflow.includes("printf 'RUNNER_SPOT_RUNNER_TARBALL_URL=%s\\n'"),
    "the optional explicit override still reaches the host .env",
  );
});

test("eval-shard executes on the runner labels frozen in the dispatch", () => {
  const workflow = read(".github/workflows/eval-shard.yml");
  assert.ok(workflow.includes("runs_on: ${{ steps.plan.outputs.runs_on }}"));
  assert.ok(workflow.includes("fromJson(needs.prepare.outputs.runs_on"));
  assert.ok(workflow.includes("dispatch.runs_on"));
});

test("deploy builds and injects the content-addressed runner scripts bundle", () => {
  const workflow = read(".github/workflows/deploy.yml");
  const writer = read("deploy/write-managed-env.sh");
  for (const expected of [
    "scripts-bundle:",
    "scripts/cache-runner-scripts.py",
    "needs: [build, runner-cache, scripts-bundle]",
    "RUNNER_SCRIPTS_BUNDLE_NAME: ${{ needs.scripts-bundle.outputs.name }}",
    "RUNNER_SCRIPTS_BUNDLE_SHA256: ${{ needs.scripts-bundle.outputs.sha256 }}",
    "RUNNER_SCRIPTS_BUNDLE_SIZE: ${{ needs.scripts-bundle.outputs.size }}",
    "printf 'RUNNER_SCRIPTS_BUNDLE_NAME=%s\\n'",
    "runner-contract/schemas/**",
    "runner/**",
  ]) {
    assert.ok(workflow.includes(expected), `scripts bundle deploy missing ${expected}`);
  }
  assert.ok(writer.includes("|RUNNER_SCRIPTS_BUNDLE_NAME|"));
  const compose = read("deploy/docker-compose.prod.yml");
  for (const name of ["NAME", "MD5", "SHA256", "SIZE"]) {
    const fallback = name === "SIZE" ? "0" : "";
    const expected = `RUNNER_SCRIPTS_BUNDLE_${name}: \${RUNNER_SCRIPTS_BUNDLE_${name}:-${fallback}}`;
    const mappings = compose.split("\n").filter((line) => line.includes(expected)).length;
    assert.equal(mappings, 2, `compose must pass RUNNER_SCRIPTS_BUNDLE_${name} to api and worker`);
  }
  assert.ok(!workflow.includes("presign_put_url"), "the deploy must not inject an expiring presigned URL");
});

const LONG_LIVED_SECRETS = [
  "SECRET_BOX_KEY",
  "POSTGRES_PASSWORD",
  "AUTH_SESSION_SECRET",
  "GATEWAY_TOKEN_SECRET",
  "RUNNER_TASK_SECRET",
  "RUNNER_HEARTBEAT_TOKEN",
  "RUNNER_ADMIN_TOKEN",
];

test("deploy workflow requires and injects every long-lived secret", () => {
  const workflow = read(".github/workflows/deploy.yml");
  for (const name of LONG_LIVED_SECRETS) {
    assert.ok(
      workflow.includes(`${name}: \${{ secrets.${name} }}`),
      `deploy workflow must read ${name} from GitHub Secrets`,
    );
    assert.ok(
      workflow.includes(`: "\${${name}:?${name} secret is required}"`),
      `deploy workflow must fail fast when ${name} is missing`,
    );
    assert.ok(
      workflow.includes(`printf '${name}=%s\\n'`),
      `deploy workflow must write ${name} to the host env`,
    );
  }
});

test("host deploy never generates or silently replaces long-lived secrets", () => {
  const script = read("deploy/deploy.sh");
  assert.equal(script.includes("openssl rand"), false);
  assert.equal(script.includes("ensure_secret"), false);
  assert.equal(script.includes("ensure_fernet_secret"), false);
  for (const name of LONG_LIVED_SECRETS) {
    assert.ok(
      script.includes(`require_secret ${name}`),
      `deploy.sh must require secret-backed ${name}`,
    );
  }
});

test("host env replacement is atomic and preserves unmanaged keys", () => {
  const writer = read("deploy/write-managed-env.sh");
  assert.ok(writer.includes("mktemp"), "the remote writer must stage a temporary env file");
  assert.ok(writer.includes('grep -Ev "^(S3_ENDPOINT|'), "managed keys must be filtered");
  assert.ok(writer.includes('>>"$output_file"'), "managed values must append to the staged env");
  assert.ok(writer.includes('chmod 600 "$output_file"'), "the staged env must be private");
  assert.ok(writer.includes('mv "$output_file" "$env_file"'), "the staged env must replace .env atomically");
  const workflow = read(".github/workflows/deploy.yml");
  assert.equal(
    workflow.includes("cat .env.tmp > .env"),
    false,
    "truncating the live .env before all values are staged risks a partial file",
  );
});

test("deploy refuses to rotate an existing host away from the GitHub secrets", () => {
  const workflow = read(".github/workflows/deploy.yml");
  const writer = read("deploy/write-managed-env.sh");
  assert.ok(workflow.includes("write-managed-env.sh"), "the host writer must be a testable script");
  assert.ok(workflow.includes("payload_digest"), "the workflow must pass a payload digest");
  assert.ok(writer.includes("sha256sum"), "secret equality must be checked by digest");
  assert.ok(
    writer.includes("Existing host long-lived secret"),
    "mismatches must fail before the host env is replaced",
  );
  assert.ok(writer.includes("partially populated"), "a partial old host must fail before replacement");
  assert.ok(writer.includes("checksum mismatch"), "truncated payloads must fail before replacement");
});

test("production compose passes long-lived secrets to api and worker", () => {
  const compose = read("deploy/docker-compose.prod.yml");
  const apiStart = compose.indexOf("\n  api:");
  const workerStart = compose.indexOf("\n  worker:");
  const webStart = compose.indexOf("\n  web:");
  assert.ok(apiStart >= 0 && workerStart > apiStart && webStart > workerStart);
  const api = compose.slice(apiStart, workerStart);
  const worker = compose.slice(workerStart, webStart);
  for (const name of [
    "SECRET_BOX_KEY",
    "AUTH_SESSION_SECRET",
    "GATEWAY_TOKEN_SECRET",
    "RUNNER_TASK_SECRET",
    "RUNNER_HEARTBEAT_TOKEN",
    "RUNNER_ADMIN_TOKEN",
  ]) {
    assert.ok(api.includes(`${name}: \${${name}:-`), `api must receive ${name}`);
  }
  for (const name of ["SECRET_BOX_KEY", "RUNNER_HEARTBEAT_TOKEN", "RUNNER_ADMIN_TOKEN"]) {
    assert.ok(worker.includes(`${name}: \${${name}:-`), `worker must receive ${name}`);
  }
  assert.ok(api.includes("${POSTGRES_PASSWORD:?}"), "api database URL must require the secret password");
  assert.ok(worker.includes("${POSTGRES_PASSWORD:?}"), "worker database URL must require the secret password");
});

test("AGENTS keeps the host-migration secret constraint", () => {
  const agents = read("AGENTS.md");
  assert.ok(agents.includes("部署必须支持换机迁移"));
  for (const name of LONG_LIVED_SECRETS) {
    assert.ok(agents.includes(name), `AGENTS.md must name ${name}`);
  }
  assert.ok(agents.includes("禁止依赖主机 `.env` 首次部署随机生成"));
});

test("deploy caches runtime CLI artifacts and passes the manifest to the api", () => {
  const workflow = read(".github/workflows/deploy.yml");
  const writer = read("deploy/write-managed-env.sh");
  const compose = read("deploy/docker-compose.prod.yml");
  assert.ok(workflow.includes("scripts/cache-runtime-artifacts.py"), "missing runtime artifact cache step");
  assert.ok(
    workflow.includes("RUNTIME_ARTIFACTS: ${{ secrets.RUNTIME_ARTIFACTS }}"),
    "the deploy job must read the runtime artifact manifest from Secrets",
  );
  assert.ok(workflow.includes("printf 'RUNTIME_ARTIFACTS=%s\\n'"), "the managed env must carry the manifest");
  assert.ok(workflow.includes("RUNTIME_ARTIFACTS must be a single line"), "the deploy must reject a multi-line manifest");
  assert.ok(writer.includes("|RUNTIME_ARTIFACTS|"), "the env writer must replace an old manifest");
  assert.ok(
    compose.includes("RUNTIME_ARTIFACTS: ${RUNTIME_ARTIFACTS:-}"),
    "the api must receive the runtime artifact manifest",
  );
  assert.equal(
    compose.split("\n").filter((line) => line.includes("RUNTIME_ARTIFACTS: ${RUNTIME_ARTIFACTS:-}")).length,
    1,
    "only the api presigns runtime artifacts; the worker does not",
  );
});

test("deploy injects dataset image sources from GitHub Secrets", () => {
  const workflow = read(".github/workflows/deploy.yml");
  const writer = read("deploy/write-managed-env.sh");
  const compose = read("deploy/docker-compose.prod.yml");
  assert.ok(workflow.includes("DATASET_IMAGE_REGISTRIES: ${{ secrets.DATASET_IMAGE_REGISTRIES }}"));
  assert.ok(workflow.includes("printf 'DATASET_IMAGE_REGISTRIES=%s\\n'"));
  assert.ok(writer.includes("DATASET_IMAGE_REGISTRIES"));
  assert.ok(compose.includes("DATASET_IMAGE_REGISTRIES: ${DATASET_IMAGE_REGISTRIES:-docker.io}"));
  assert.equal(
    read("deploy/deploy.sh").includes("set_env DATASET_IMAGE_REGISTRIES"),
    false,
    "deploy.sh must not overwrite the Secret value written by write-managed-env.sh",
  );
});

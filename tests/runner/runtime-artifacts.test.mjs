import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  RuntimeArtifactError,
  fetchRuntimeArtifacts,
  installReferencesArtifacts,
  rewriteInstallCommandForArtifacts,
} from "../../runner/lib/runtime-artifacts.mjs";

const PAYLOAD = Buffer.from("codespec-tarball-bytes");
const DIGEST = createHash("sha256").update(PAYLOAD).digest("hex");

function startServer(routes) {
  const server = createServer((request, response) => {
    const route = routes[request.url];
    if (!route) {
      response.writeHead(404);
      response.end("missing");
      return;
    }
    response.writeHead(route.status ?? 200, { "content-type": "application/octet-stream" });
    response.end(route.body ?? PAYLOAD);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: (path) => `http://127.0.0.1:${port}${path}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function tempDir() {
  return mkdtempSync(join(tmpdir(), "runtime-artifacts-test-"));
}

test("install commands opt in by referencing ASSET_ARTIFACT_DIR", () => {
  assert.equal(installReferencesArtifacts('npm install -g "$ASSET_ARTIFACT_DIR/x.tgz"'), true);
  assert.equal(installReferencesArtifacts("npm ci && npm run build"), false);
  assert.equal(installReferencesArtifacts(null), false);
});

test("a legacy tarball URL is rewritten to prefer the local mount with a fallback", () => {
  const command =
    'npm install -g --prefix "$HOME" --no-audit --no-fund https://github.com/example/releases/download/v1/codespec-1.3.1.tgz';
  const result = rewriteInstallCommandForArtifacts(command, [
    { filename: "codespec-1.3.1.tgz", source: "internal" },
  ]);
  assert.equal(result.substitutions.length, 1);
  assert.equal(result.substitutions[0].filename, "codespec-1.3.1.tgz");
  assert.match(result.command, /^_asset_artifact_0="\/asset-artifacts\/codespec-1\.3\.1\.tgz"/);
  assert.match(
    result.command,
    /\[ -f "\$_asset_artifact_0" \] \|\| _asset_artifact_0="https:\/\/github\.com\/example\/releases\/download\/v1\/codespec-1\.3\.1\.tgz"/,
  );
  assert.match(
    result.command,
    /npm install -g --prefix "\$HOME" --no-audit --no-fund "\$_asset_artifact_0"$/,
  );
});

test("a rewrite inside double quotes stays one shell word", () => {
  const command = 'npm install -g "https://example.test/codespec-1.3.1.tgz"';
  const result = rewriteInstallCommandForArtifacts(command, [
    { filename: "codespec-1.3.1.tgz", source: "public" },
  ]);
  assert.equal(result.substitutions.length, 1);
  assert.match(result.command, /npm install -g "\$_asset_artifact_0"$/);
});

test("a single-quoted URL is replaced as a whole quoted literal", () => {
  const singleQuoted =
    "npm install -g 'https://example.test/codespec-1.3.1.tgz'";
  const result = rewriteInstallCommandForArtifacts(singleQuoted, [
    { filename: "codespec-1.3.1.tgz", source: "internal" },
  ]);
  assert.equal(result.substitutions.length, 1);
  assert.match(result.command, /npm install -g "\$_asset_artifact_0"$/);
  assert.match(result.command, /_asset_artifact_0="https:\/\/example\.test\/codespec-1\.3\.1\.tgz"/);
});

test("a single-quoted URL inside a double-quoted python -c keeps python quotes", () => {
  const command =
    "python3 -c \"import urllib.request as u; u.urlretrieve('https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.gz','$HOME/node.tar.gz')\"";
  const result = rewriteInstallCommandForArtifacts(command, [
    { filename: "node-v22.14.0-linux-x64.tar.gz", source: "internal" },
  ]);
  assert.equal(result.substitutions.length, 1);
  assert.ok(
    result.command.includes(
      `u.urlretrieve('"$_asset_artifact_0"','$HOME/node.tar.gz')`,
    ),
    result.command,
  );
});

test("a command already using the mount is left alone", () => {
  const explicit =
    'tarball="$ASSET_ARTIFACT_DIR/codespec-1.3.1.tgz"\n[ -f "$tarball" ] || tarball="https://example.test/codespec-1.3.1.tgz"\nnpm install -g "$tarball"';
  const result = rewriteInstallCommandForArtifacts(explicit, [
    { filename: "codespec-1.3.1.tgz", source: "internal" },
  ]);
  assert.equal(result.command, explicit);
  assert.equal(result.substitutions.length, 0);
});

test("an unrelated URL is not rewritten", () => {
  const command = 'npm install -g https://example.test/other-2.0.0.tgz';
  const result = rewriteInstallCommandForArtifacts(command, [
    { filename: "codespec-1.3.1.tgz", source: "internal" },
  ]);
  assert.equal(result.command, command);
  assert.equal(result.substitutions.length, 0);
});

test("internal URL downloads, verifies and exposes a readable mount", async () => {
  const server = await startServer({ "/codespec.tgz": {} });
  const destination = tempDir();
  try {
    const files = await fetchRuntimeArtifacts(
      [{ filename: "codespec.tgz", sha256: DIGEST, url: server.url("/codespec.tgz") }],
      { destination },
    );
    assert.equal(files.length, 1);
    assert.equal(files[0].source, "internal");
    assert.equal(files[0].size, PAYLOAD.length);
    assert.deepEqual(readFileSync(join(destination, "codespec.tgz")), PAYLOAD);
    assert.equal(statSync(destination).mode & 0o777, 0o755);
    assert.equal(statSync(join(destination, "codespec.tgz")).mode & 0o777, 0o644);
  } finally {
    await server.close();
    rmSync(destination, { recursive: true, force: true });
  }
});

test("an unreachable internal endpoint falls back to the public URL", async () => {
  const server = await startServer({ "/public/codespec.tgz": { body: PAYLOAD } });
  const destination = tempDir();
  try {
    const files = await fetchRuntimeArtifacts(
      [
        {
          filename: "codespec.tgz",
          sha256: `sha256:${DIGEST}`,
          // Port 1 is refused, so the first candidate fails fast.
          url: "http://127.0.0.1:1/codespec.tgz",
          public_url: server.url("/public/codespec.tgz"),
        },
      ],
      { destination },
    );
    assert.equal(files[0].source, "public");
  } finally {
    await server.close();
    rmSync(destination, { recursive: true, force: true });
  }
});

test("a digest mismatch is refused before the file is written", async () => {
  const server = await startServer({ "/codespec.tgz": {} });
  const destination = tempDir();
  try {
    await assert.rejects(
      fetchRuntimeArtifacts(
        [{ filename: "codespec.tgz", sha256: "0".repeat(64), url: server.url("/codespec.tgz") }],
        { destination },
      ),
      (error) => {
        assert.ok(error instanceof RuntimeArtifactError);
        assert.equal(error.code, "asset_artifact_unavailable");
        assert.match(error.message, /sha256 不匹配/);
        return true;
      },
    );
    assert.equal(
      statSync(destination).isDirectory(),
      true,
      "only the mount directory may exist after a rejected artifact",
    );
  } finally {
    await server.close();
    rmSync(destination, { recursive: true, force: true });
  }
});

test("both candidates failing surfaces the filename and does not leak the URL", async () => {
  const server = await startServer({});
  const destination = tempDir();
  const url = server.url("/codespec.tgz?X-Amz-Signature=secret");
  try {
    await assert.rejects(
      fetchRuntimeArtifacts(
        [{ filename: "codespec.tgz", sha256: DIGEST, url, public_url: url }],
        { destination },
      ),
      (error) => {
        assert.equal(error.code, "asset_artifact_unavailable");
        assert.match(error.message, /codespec\.tgz/);
        assert.doesNotMatch(error.message, /X-Amz-Signature/);
        return true;
      },
    );
  } finally {
    await server.close();
    rmSync(destination, { recursive: true, force: true });
  }
});

test("invalid descriptors are rejected before any download", async () => {
  const destination = tempDir();
  try {
    for (const descriptor of [
      { filename: "../escape.tgz", sha256: DIGEST, url: "http://127.0.0.1:1/x" },
      { filename: "x.tgz", sha256: "not-a-digest", url: "http://127.0.0.1:1/x" },
      { filename: "x.tgz", sha256: DIGEST, url: "file:///etc/passwd" },
      { filename: "x.tgz", sha256: DIGEST, public_url: "ftp://example.com/x" },
      null,
    ]) {
      await assert.rejects(
        fetchRuntimeArtifacts([descriptor], { destination }),
        (error) => {
          assert.ok(error instanceof RuntimeArtifactError);
          return true;
        },
      );
    }
    await assert.rejects(fetchRuntimeArtifacts([], { destination }), RuntimeArtifactError);
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
});

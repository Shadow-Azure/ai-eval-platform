// SWE-bench dataset adapter. The core runner knows nothing about /testbed,
// git patches, pytest or F2P/P2P; it only calls this adapter.
export const key = "swebench";

const DJANGO_REPO = "django/django";
const PYTHON = "/opt/miniconda3/envs/testbed/bin/python";
// Official SWE-bench test commands (harness constants). Django accepts module
// labels such as model_forms.tests, not unittest display names or pytest
// node ids. The official harness pins 1.9 to the no-parallel variant.
const DJANGO_TEST_COMMAND = "./tests/runtests.py --verbosity 2 --settings=test_sqlite --parallel 1";
const DJANGO_TEST_COMMAND_NO_PARALLEL = "./tests/runtests.py --verbosity 2";
const DJANGO_EVAL_ENV = [
  "export LANG=en_US.UTF-8",
  "export LC_ALL=en_US.UTF-8",
  "export PYTHONIOENCODING=utf8",
  "export LANGUAGE=en_US:en",
].join(" && ");
// Disable pytest colour output as well as stripping it at parse time: the
// adapter must not depend on the test command's colour configuration.
const PYTEST_ARGS = ["-m", "pytest", "-q", "-rA", "--color=no"];
const NO_COLOR_ENV = ["-e", "NO_COLOR=1", "-e", "PY_COLORS=0"];

// Official SWE-bench NON_TEST_EXTS: a test patch may touch fixtures next to
// the tests, and those files must not become test-selection arguments.
const NON_TEST_EXTS = [
  ".json",
  ".png",
  ".csv",
  ".txt",
  ".md",
  ".jpg",
  ".jpeg",
  ".pkl",
  ".yml",
  ".yaml",
  ".toml",
];

function isDjango(task) {
  return task?.repo === DJANGO_REPO;
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

export function environmentImage(task) {
  return task.environment_image || task.scoring_image_digest || task.execution_image_digest;
}

export function applyTestPatchArgs(image, workdir, patchPath) {
  return [
    "run", "--rm", "-v", `${workdir}:/testbed`, "-v", `${patchPath}:/tmp/test.patch:ro`,
    image, "bash", "-lc", "cd /testbed && git apply --whitespace=nowarn /tmp/test.patch",
  ];
}

/**
 * Files changed by the official test patch are the test directives, exactly as
 * the SWE-bench harness derives them. Django modules are addressed as dotted
 * module paths; every other repo keeps repository-relative file paths.
 */
export function testDirectives(task) {
  const files = [...String(task?.test_patch || "").matchAll(/^diff --git a\/.+ b\/(.+)$/gm)]
    .map((match) => match[1].trim())
    .filter((file) => file && !NON_TEST_EXTS.some((ext) => file.endsWith(ext)));
  if (!isDjango(task)) return files;
  return files.map((file) => {
    const withoutExt = file.endsWith(".py") ? file.slice(0, -".py".length) : file;
    const withoutTestsPrefix = withoutExt.startsWith("tests/")
      ? withoutExt.slice("tests/".length)
      : withoutExt;
    return withoutTestsPrefix.replaceAll("/", ".");
  });
}

/** The repository test entry point, without directives. */
export function testCommand(task) {
  if (!isDjango(task)) return `${PYTHON} ${PYTEST_ARGS.join(" ")}`;
  const version = String(task?.version ?? "").trim();
  const command = version === "1.9" ? DJANGO_TEST_COMMAND_NO_PARALLEL : DJANGO_TEST_COMMAND;
  return `${PYTHON} ${command}`;
}

export function testArgs(image, workdir, taskOrDirectives) {
  // Older callers passed the expected test ids as the third argument. Treat an
  // array as directives so the adapter keeps that seam without using expected
  // test names as command arguments.
  const task = Array.isArray(taskOrDirectives) ? null : taskOrDirectives;
  const directives = Array.isArray(taskOrDirectives) ? taskOrDirectives : testDirectives(task);
  const docker = ["run", "--rm", ...NO_COLOR_ENV, "-v", `${workdir}:/testbed`, image];
  if (isDjango(task)) {
    const command = [testCommand(task), ...directives.map(shellQuote)].join(" ");
    return [...docker, "bash", "-lc", `cd /testbed && ${DJANGO_EVAL_ENV} && ${command}`];
  }
  return [...docker, PYTHON, ...PYTEST_ARGS, ...directives];
}

/**
 * Expected metrics remain the comparison set; they are never passed to the
 * test command. Kept exported for callers that only need the list.
 */
export function testIds(task) {
  const expected = task.expected_metrics || {};
  return [...(expected.fail_to_pass || []), ...(expected.pass_to_pass || [])];
}

// pytest colourises PASSED/FAILED by default when a terminal or forced colour
// config is present; the SGR prefix sits before the status word, so strip it
// before any line matching. Django logs are handled the same way.
const ANSI_SGR_RE = /\x1b\[[0-9;]*m/g;

function stripAnsi(value) {
  return String(value ?? "").replace(ANSI_SGR_RE, "");
}

function parsePytestLog(output) {
  const statuses = new Map();
  for (const rawLine of String(output || "").split("\n")) {
    const match = /^(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\s+(\S+)/.exec(stripAnsi(rawLine).trim());
    if (!match) continue;
    statuses.set(match[2], match[1]);
  }
  return statuses;
}

/**
 * Port of the official SWE-bench Django parser. Django's unittest runner
 * prints `test_name (module.Class) ... ok` (with an optional docstring line),
 * where the F2P/P2P lists store the display name exactly as printed.
 */
function parseDjangoLog(output) {
  const statuses = new Map();
  let previousTest = null;
  for (const rawLine of String(output || "").split("\n")) {
    let line = stripAnsi(rawLine).trim();

    if (line.includes("--version is equivalent to version")) {
      statuses.set("--version is equivalent to version", "PASSED");
    }

    // The result may be printed after a multiline test; remember the test
    // name from the line carrying the separator.
    if (line.includes(" ... ")) previousTest = line.split(" ... ")[0];

    for (const suffix of [" ... ok", " ... OK", " ...  OK"]) {
      if (!line.endsWith(suffix)) continue;
      // django__django-7188: a long migration banner swallowed the test name.
      if (line.startsWith("Applying sites.0002_alter_domain_unique...test_no_migrations")) {
        line = line.split("...").slice(1).join("...").trim();
      }
      statuses.set(line.slice(0, -suffix.length), "PASSED");
      break;
    }
    if (line.includes(" ... skipped")) {
      statuses.set(line.split(" ... skipped")[0], "SKIPPED");
    }
    if (line.endsWith(" ... FAIL")) {
      statuses.set(line.slice(0, -" ... FAIL".length), "FAILED");
    }
    // unittest prints "FAIL: test_name (module.Class)". A bare "ERROR: ..."
    // from pytest (for example "file or directory not found") is a command
    // error, not a test result, so require the unittest display-name shape.
    if (/^FAIL: \S+ \(/.test(line)) {
      statuses.set(line.split(/\s+/)[1], "FAILED");
    }
    if (line.endsWith(" ... ERROR")) {
      statuses.set(line.slice(0, -" ... ERROR".length), "ERROR");
    }
    if (/^ERROR: \S+ \(/.test(line)) {
      statuses.set(line.split(/\s+/)[1], "ERROR");
    }
    if (previousTest !== null && line.replace(/^\s+/, "").startsWith("ok")) {
      // The test passed, but it printed additional lines between "..." and
      // "ok"; the parser must attach the result to the remembered test.
      statuses.set(previousTest, "PASSED");
    }
  }
  return statuses;
}

function parseTestLog(task, output) {
  return isDjango(task) ? parseDjangoLog(output) : parsePytestLog(output);
}

export function parseReport(task, output, options = {}) {
  const opts = typeof options === "number" ? { exitStatus: options } : (options || {});
  const expected = task.expected_metrics || {};
  const failToPass = expected.fail_to_pass || [];
  const passToPass = expected.pass_to_pass || [];
  const statuses = parseTestLog(task, output);

  // A command that produced no parseable test status never ran the expected
  // tests (the old Django bug: pytest treated unittest display names as file
  // paths). Surface it as a scoring failure instead of marking every expected
  // test as failed, which silently made every Django case unresolved.
  const exitStatus = opts.exitStatus ?? opts.status ?? opts.exitCode;
  const commandFailed = !Number.isInteger(exitStatus) || exitStatus !== 0;
  if (failToPass.length + passToPass.length > 0 && statuses.size === 0 && commandFailed) {
    const tail = stripAnsi(output)
      .trim()
      .split("\n")
      .slice(-10)
      .join("\n")
      .slice(-1500);
    const cause = Number.isInteger(exitStatus) ? `，exit=${exitStatus}` : "";
    throw new Error(
      `scoring_failed: 测试命令未产生可解析的测试结果（repo=${task.repo ?? "unknown"}${cause}）` +
        (tail ? `\n${tail}` : ""),
    );
  }

  const passed = (id) => statuses.get(id) === "PASSED";
  const success = (ids) => ids.filter(passed);
  const failure = (ids) => ids.filter((id) => !passed(id));
  const resolved =
    failToPass.length > 0 &&
    failToPass.every(passed) &&
    passToPass.every(passed);
  return {
    score: {
      [task.case_key]: {
        resolved,
        tests_status: {
          FAIL_TO_PASS: { success: success(failToPass), failure: failure(failToPass) },
          PASS_TO_PASS: { success: success(passToPass), failure: failure(passToPass) },
          FAIL_TO_FAIL: { success: [], failure: [] },
          PASS_TO_FAIL: { success: [], failure: [] },
        },
      },
    },
    resultStatus: resolved ? "resolved" : "unresolved",
  };
}

export function workspacePath() {
  return "/testbed";
}

export function constraints() {
  return [
    "Do not modify test files; the official test patch is applied after you finish.",
    "Keep the change minimal and limited to production code.",
  ];
}

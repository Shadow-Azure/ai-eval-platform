import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getDatasetAdapter, getRuntimeAdapter, datasetAdapterKeys, runtimeAdapterKeys } from "../../runner/lib/adapters.mjs";

test("registry exposes the built-in plugins", () => {
  assert.deepEqual(datasetAdapterKeys(), ["swebench"]);
  assert.deepEqual(runtimeAdapterKeys(), ["claude-code"]);
  assert.throws(() => getDatasetAdapter("missing"), /unsupported dataset adapter/);
  assert.throws(() => getRuntimeAdapter("missing"), /unsupported runtime adapter/);
});

test("SWE-bench adapter resolves environment image and official report", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = {
    case_key: "astropy__astropy-12907",
    environment_image: "registry/sweb:latest",
    expected_metrics: { fail_to_pass: ["t::a"], pass_to_pass: ["t::b"] },
  };
  assert.equal(adapter.environmentImage(task), "registry/sweb:latest");
  const report = adapter.parseReport(task, ["PASSED t::a", "PASSED t::b"].join("\n"));
  assert.equal(report.resultStatus, "resolved");
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.success, ["t::a"]);
});

test("SWE-bench adapter reports unresolved when F2P fails", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = {
    case_key: "astropy__astropy-12907",
    expected_metrics: { fail_to_pass: ["t::a"], pass_to_pass: ["t::b"] },
  };
  const report = adapter.parseReport(task, ["FAILED t::a", "PASSED t::b"].join("\n"));
  assert.equal(report.resultStatus, "unresolved");
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.failure, ["t::a"]);
});

test("Claude Code runtime installs from npm mirror and launches smoke", () => {
  const adapter = getRuntimeAdapter("claude-code");
  assert.match(adapter.installScript(), /registry\.npmmirror\.com/);
  assert.match(adapter.agentScript(), /claude-code-smoke\.mjs/);
});

test("Claude Code task template is dataset-agnostic and injects constraints", () => {
  const runtime = getRuntimeAdapter("claude-code");
  const prompt = runtime.buildPrompt({
    problem: "fix the separator",
    workspace: "/testbed",
    constraints: ["do not edit tests"],
  });
  assert.match(prompt, /autonomous software engineer/);
  assert.match(prompt, /\/testbed/);
  assert.match(prompt, /fix the separator/);
  assert.match(prompt, /do not edit tests/);
  assert.doesNotMatch(prompt, /astropy/);
});

test("SWE-bench adapter supplies workspace and constraints", () => {
  const dataset = getDatasetAdapter("swebench");
  assert.equal(dataset.workspacePath(), "/testbed");
  assert.ok(dataset.constraints().some((item) => item.includes("test files")));
});

const djangoTask = (overrides = {}) => ({
  case_key: "django__django-11163",
  repo: "django/django",
  version: "3.0",
  test_patch: [
    "diff --git a/tests/model_forms/tests.py b/tests/model_forms/tests.py",
    "--- a/tests/model_forms/tests.py",
    "+++ b/tests/model_forms/tests.py",
    "@@ -1,1 +1,1 @@",
  ].join("\n"),
  expected_metrics: {
    fail_to_pass: ["test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests)"],
    pass_to_pass: ["A custom formfield_callback is used if provided"],
  },
  ...overrides,
});

test("SWE-bench test directives come from the test patch, not expected ids", () => {
  const adapter = getDatasetAdapter("swebench");
  assert.deepEqual(adapter.testDirectives(djangoTask()), ["model_forms.tests"]);

  const withNonTestFixture = djangoTask({
    test_patch: [
      "diff --git a/tests/model_forms/tests.py b/tests/model_forms/tests.py",
      "diff --git a/tests/model_forms/fixtures/logo.png b/tests/model_forms/fixtures/logo.png",
    ].join("\n"),
  });
  assert.deepEqual(adapter.testDirectives(withNonTestFixture), ["model_forms.tests"]);

  const astropy = {
    repo: "astropy/astropy",
    test_patch: "diff --git a/astropy/table/tests/test_mixin.py b/astropy/table/tests/test_mixin.py",
  };
  assert.deepEqual(adapter.testDirectives(astropy), ["astropy/table/tests/test_mixin.py"]);
});

test("Django uses the runtests entry point and never passes display names to pytest", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = djangoTask();
  const args = adapter.testArgs("registry/django:latest", "/tmp/eval-work", task);
  const command = args.at(-1);
  assert.equal(args.at(-3), "bash");
  assert.equal(args.at(-2), "-lc");
  assert.match(command, /cd \/testbed/);
  assert.match(command, /\/opt\/miniconda3\/envs\/testbed\/bin\/python/);
  assert.match(command, /\.\/tests\/runtests\.py --verbosity 2 --settings=test_sqlite --parallel 1/);
  assert.match(command, /model_forms\.tests/);
  assert.match(command, /LANG=en_US\.UTF-8/);
  assert.doesNotMatch(command, /test_modelform_subclassed_model/);
  assert.ok(args.includes("NO_COLOR=1"));
  assert.ok(args.includes("PY_COLORS=0"));

  const legacy = adapter.testArgs("registry/django:latest", "/tmp/eval-work", djangoTask({ version: "1.9" }));
  assert.match(legacy.at(-1), /\.\/tests\/runtests\.py --verbosity 2/);
  assert.doesNotMatch(legacy.at(-1), /--parallel/);
});

test("non-Django repos keep pytest and use test-file directives", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = {
    case_key: "astropy__astropy-12907",
    repo: "astropy/astropy",
    test_patch: "diff --git a/astropy/table/tests/test_mixin.py b/astropy/table/tests/test_mixin.py",
    expected_metrics: { fail_to_pass: ["astropy/table/tests/test_mixin.py::test_ndarray_mixin"], pass_to_pass: [] },
  };
  const args = adapter.testArgs("registry/astropy:latest", "/tmp/eval-work", task);
  assert.ok(args.includes("-m"));
  assert.ok(args.includes("pytest"));
  assert.ok(args.includes("-rA"));
  assert.ok(args.includes("--color=no"));
  assert.ok(args.includes("NO_COLOR=1"));
  assert.ok(args.includes("PY_COLORS=0"));
  assert.equal(args.at(-1), "astropy/table/tests/test_mixin.py");
});

test("Django report parser matches unittest display names and docstrings", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = djangoTask();
  const output = [
    "System check identified no issues (0 silenced).",
    "test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests) ... ok",
    "test_custom_callback (model_forms.tests.ModelFormBaseTest)",
    "A custom formfield_callback is used if provided ... ok",
    "Ran 2 tests in 0.010s",
    "OK",
  ].join("\n");
  const report = adapter.parseReport(task, output);
  assert.equal(report.resultStatus, "resolved");
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.success, task.expected_metrics.fail_to_pass);
  assert.deepEqual(report.score[task.case_key].tests_status.PASS_TO_PASS.success, task.expected_metrics.pass_to_pass);
});

test("Django report parser marks failures and errors instead of all-pass", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = djangoTask();
  const output = [
    "test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests) ... FAIL",
    "test_custom_callback (model_forms.tests.ModelFormBaseTest)",
    "A custom formfield_callback is used if provided ... ERROR",
    "FAIL: test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests)",
    "ERROR: test_custom_callback (model_forms.tests.ModelFormBaseTest)",
  ].join("\n");
  const report = adapter.parseReport(task, output);
  assert.equal(report.resultStatus, "unresolved");
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.success, []);
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.failure, task.expected_metrics.fail_to_pass);
  assert.deepEqual(report.score[task.case_key].tests_status.PASS_TO_PASS.failure, task.expected_metrics.pass_to_pass);
});

test("pytest summary lines still drive F2P/P2P status", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = {
    case_key: "astropy__astropy-12907",
    repo: "astropy/astropy",
    expected_metrics: {
      fail_to_pass: ["t::a", "t::b"],
      pass_to_pass: ["t::c"],
    },
  };
  const report = adapter.parseReport(
    task,
    ["PASSED t::a", "FAILED t::b - AssertionError: nope", "ERROR t::c - import error"].join("\n"),
  );
  assert.equal(report.resultStatus, "unresolved");
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.success, ["t::a"]);
  assert.deepEqual(report.score[task.case_key].tests_status.FAIL_TO_PASS.failure, ["t::b"]);
  assert.deepEqual(report.score[task.case_key].tests_status.PASS_TO_PASS.failure, ["t::c"]);
});

test("pytest parser strips ANSI colour codes and restores astropy-14598 scoring", () => {
  const adapter = getDatasetAdapter("swebench");
  const output = readFileSync(
    new URL("../fixtures/runner/pytest-astropy-14598-ansi.log", import.meta.url),
    "utf8",
  );
  assert.match(output, /\x1b\[32mPASSED/);
  const task = {
    case_key: "astropy__astropy-14598",
    repo: "astropy/astropy",
    expected_metrics: {
      fail_to_pass: [
        "astropy/io/fits/tests/test_header.py::TestHeaderFunctions::test_long_string_value_with_quotes",
      ],
      pass_to_pass: [
        "astropy/io/fits/tests/test_header.py::TestRecordValuedKeywordCards::test_fitsheader_table_feature",
      ],
    },
  };
  const report = adapter.parseReport(task, output, { exitStatus: 1 });
  assert.equal(report.resultStatus, "unresolved");
  assert.deepEqual(
    report.score[task.case_key].tests_status.FAIL_TO_PASS.failure,
    task.expected_metrics.fail_to_pass,
  );
  assert.deepEqual(
    report.score[task.case_key].tests_status.PASS_TO_PASS.success,
    task.expected_metrics.pass_to_pass,
  );
});

test("Django report parser tolerates ANSI colour codes", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = djangoTask();
  const output = [
    "\x1b[32mtest_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests) ... ok\x1b[0m",
    "\x1b[32mtest_custom_callback (model_forms.tests.ModelFormBaseTest)\x1b[0m",
    "\x1b[32mA custom formfield_callback is used if provided ... ok\x1b[0m",
  ].join("\n");
  const report = adapter.parseReport(task, output);
  assert.equal(report.resultStatus, "resolved");
  assert.deepEqual(
    report.score[task.case_key].tests_status.FAIL_TO_PASS.success,
    task.expected_metrics.fail_to_pass,
  );
  assert.deepEqual(
    report.score[task.case_key].tests_status.PASS_TO_PASS.success,
    task.expected_metrics.pass_to_pass,
  );
});

test("scoring_failed diagnostics drop ANSI colour codes", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = djangoTask();
  assert.throws(
    () =>
      adapter.parseReport(task, "\x1b[31mERROR: file or directory not found\x1b[0m", {
        exitStatus: 4,
      }),
    (error) => {
      assert.match(error.message, /scoring_failed/);
      assert.match(error.message, /ERROR: file or directory not found/);
      assert.doesNotMatch(error.message, /\x1b\[/);
      return true;
    },
  );
});

test("unparseable scoring output is a scoring failure, not a silent all-fail", () => {
  const adapter = getDatasetAdapter("swebench");
  const task = djangoTask();
  assert.throws(
    () =>
      adapter.parseReport(
        task,
        "ERROR: file or directory not found: test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests)\nno tests ran",
        { exitStatus: 4 },
      ),
    /scoring_failed/,
  );
  assert.throws(() => adapter.parseReport(task, "", { exitCode: 4 }), /scoring_failed/);
  assert.throws(() => adapter.parseReport(task, ""), /scoring_failed/);
});

"""Issue #453: per-attempt asset-install evidence survives the control plane.

The runner classifies one bounded install retry window and sends structured
attempts; the console and the HE report read the same persisted record. These
tests pin the validation boundary (callback payload and score report) without
requiring a database.
"""

from __future__ import annotations

from app.scoring.swebench import normalize_failure_detail, parse_report

ATTEMPTS = [
    {
        "attempt": 1,
        "transient": True,
        "code": "ETIMEDOUT",
        "summary": "[ETIMEDOUT] 资产 install 执行失败：docker 执行失败：spawnSync docker ETIMEDOUT",
    },
    {
        "attempt": 2,
        "transient": True,
        "code": "E503",
        "summary": "[E503] npm error code E503 — npm error 503 Service Unavailable",
    },
    {
        "attempt": 3,
        "transient": False,
        "code": "E404",
        "summary": "[E404] npm error code E404 — npm error 404 Not Found - GET https://github.com/x/codespec.tgz",
    },
]


def test_callback_failure_keeps_every_attempt() -> None:
    detail = normalize_failure_detail(
        {
            "code": "asset_source_install_transient",
            "message": "资产 install 连续 3 次尝试失败（任一次瞬态即按瞬态归类）",
            "phase": "install",
            "retryable": True,
            "attempts": ATTEMPTS,
        }
    )

    assert detail is not None
    assert detail["code"] == "asset_source_install_transient"
    assert detail["attempts"] == ATTEMPTS


def test_score_report_failure_keeps_every_attempt() -> None:
    parsed = parse_report(
        {
            "case-a": {
                "resolved": False,
                "error": "asset_source_install_failed",
                "message": "资产 install 失败",
                "failure": {
                    "code": "asset_source_install_transient",
                    "message": "资产 install 连续 3 次尝试失败",
                    "retryable": True,
                    "attempts": ATTEMPTS,
                },
            }
        },
        "case-a",
    )

    assert parsed.failure is not None
    assert parsed.failure.code == "asset_source_install_transient"
    assert [attempt.as_dict() for attempt in parsed.failure.attempts] == ATTEMPTS


def test_malformed_attempts_are_dropped_and_capped() -> None:
    detail = normalize_failure_detail(
        {
            "code": "asset_source_install_failed",
            "attempts": [
                "not-an-object",
                {"attempt": 0, "transient": False, "code": "E404", "summary": "index fallback"},
                {"attempt": 2, "transient": "yes", "code": "E404", "summary": "bad transient"},
                {"attempt": 3, "transient": False, "code": "", "summary": "missing code"},
                {"attempt": 4, "transient": False, "code": "E404", "summary": "kept"},
                {"attempt": 5, "transient": False, "code": "E404", "summary": "also kept"},
                {"attempt": 6, "transient": False, "code": "E404", "summary": "kept too"},
                {"attempt": 7, "transient": False, "code": "E404", "summary": "fourth valid"},
                {"attempt": 8, "transient": False, "code": "E404", "summary": "capped"},
            ],
        }
    )

    assert detail is not None
    # The invalid attempt number falls back to its list position (2); the cap
    # keeps at most five valid entries, so the sixth valid one is dropped.
    assert detail.get("attempts") == [
        {"attempt": 2, "transient": False, "code": "E404", "summary": "index fallback"},
        {"attempt": 4, "transient": False, "code": "E404", "summary": "kept"},
        {"attempt": 5, "transient": False, "code": "E404", "summary": "also kept"},
        {"attempt": 6, "transient": False, "code": "E404", "summary": "kept too"},
        {"attempt": 7, "transient": False, "code": "E404", "summary": "fourth valid"},
    ]


def test_failure_without_attempts_keeps_the_legacy_shape() -> None:
    detail = normalize_failure_detail(
        {"code": "model_authentication_failed", "message": "HTTP 401", "http_status": 401}
    )

    assert detail == {
        "code": "model_authentication_failed",
        "message": "HTTP 401",
        "http_status": 401,
    }
    assert "attempts" not in detail


def test_attempt_summary_is_bounded() -> None:
    detail = normalize_failure_detail(
        {
            "code": "asset_source_install_failed",
            "attempts": [
                {
                    "attempt": 1,
                    "transient": False,
                    "code": "E404",
                    "summary": "x" * 500,
                }
            ],
        }
    )

    assert detail is not None
    assert len(detail["attempts"][0]["summary"]) == 220

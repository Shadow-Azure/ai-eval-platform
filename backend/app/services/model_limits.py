"""Output and thinking budget for one model credential (issue #475).

The same Claude Code default (``max_tokens=32000`` and a thinking budget of
``max_tokens - 1``) is wrong for providers whose ``max_tokens`` counts reply
and thinking together. The budget therefore belongs to the model credential,
not to a provider branch in the runner:

- the console stores the three optional fields in ``ModelConfig.limits_json``;
- a run freezes the effective values so a later credential edit cannot change
  an evaluation that already started;
- the tasks API hands the frozen values to the runner, which maps them to
  ``CLAUDE_CODE_MAX_OUTPUT_TOKENS`` and ``MAX_THINKING_TOKENS``.

Empty fields preserve the historical behaviour for every existing model. The
one exception is ``aliyun-bailian``, whose documented Claude Code integration
recommends an explicit output budget; that default applies when the field is
left empty.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ..models import ModelConfig

ACCOUNTING_VALUES = ("provider_default", "combined", "separate")
BUDGET_KEYS = ("output_token_accounting", "max_output_tokens", "max_thinking_tokens")
MIN_BUDGET_TOKENS = 1024
MAX_BUDGET_TOKENS = 262144

# Provider-level fallback used only when the credential leaves the field empty.
# qwen3.8-flash is the documented case: its max_tokens covers reply plus
# thinking, and 131072 is its maximum output. The thinking budget leaves room
# for an actual tool call instead of consuming the whole window.
PROVIDER_BUDGET_DEFAULTS: dict[str, dict[str, int]] = {
    "aliyun-bailian": {
        "max_output_tokens": 131072,
        "max_thinking_tokens": 32768,
    },
}


class ModelLimitsError(ValueError):
    """A budget field failed validation; ``field`` maps to the console form."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field
        self.message = message


def _validate_int(value: Any, field: str) -> int | None:
    if value is None or value == "":
        return None
    # ``bool`` is an ``int`` subclass in Python; a checkbox is not a budget.
    if isinstance(value, bool) or not isinstance(value, int):
        raise ModelLimitsError(field, "必须是整数")
    if value < MIN_BUDGET_TOKENS or value > MAX_BUDGET_TOKENS:
        raise ModelLimitsError(
            field, f"必须在 {MIN_BUDGET_TOKENS} 到 {MAX_BUDGET_TOKENS} 之间"
        )
    return value


def _stored_int(value: Any) -> int | None:
    """Read a persisted value leniently; legacy rows may hold anything."""

    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value if MIN_BUDGET_TOKENS <= value <= MAX_BUDGET_TOKENS else None


def normalize_limits(limits: Mapping[str, Any] | None) -> dict[str, Any]:
    """Validate and clean the known budget keys, preserving any other limits."""

    if limits is None:
        return {}
    if not isinstance(limits, Mapping):
        raise ModelLimitsError("limits", "必须是对象")
    cleaned: dict[str, Any] = dict(limits)
    accounting = cleaned.get("output_token_accounting")
    if accounting in (None, ""):
        cleaned.pop("output_token_accounting", None)
        accounting = None
    elif accounting not in ACCOUNTING_VALUES:
        raise ModelLimitsError(
            "output_token_accounting",
            f"必须是 {', '.join(ACCOUNTING_VALUES)} 之一",
        )
    else:
        cleaned["output_token_accounting"] = accounting

    max_output = _validate_int(cleaned.get("max_output_tokens"), "max_output_tokens")
    max_thinking = _validate_int(cleaned.get("max_thinking_tokens"), "max_thinking_tokens")
    for key, value in (
        ("max_output_tokens", max_output),
        ("max_thinking_tokens", max_thinking),
    ):
        if value is None:
            cleaned.pop(key, None)
        else:
            cleaned[key] = value

    if max_thinking is not None and max_output is None:
        raise ModelLimitsError(
            "max_output_tokens", "设置思考预算时请同时填写最大输出 Token"
        )
    if accounting == "combined" and max_output is not None and max_thinking is not None:
        if max_output <= max_thinking:
            raise ModelLimitsError(
                "max_thinking_tokens", "合并计数时思考预算必须小于最大输出 Token"
            )
    return cleaned


def provider_budget_defaults(provider: str | None) -> dict[str, int]:
    key = (provider or "").strip().lower()
    if key in PROVIDER_BUDGET_DEFAULTS:
        return dict(PROVIDER_BUDGET_DEFAULTS[key])
    if "bailian" in key:
        return dict(PROVIDER_BUDGET_DEFAULTS["aliyun-bailian"])
    return {}


def resolve_model_budget(config: ModelConfig | None) -> dict[str, Any]:
    """Return the effective budget frozen on a run and sent to the runner."""

    raw = dict(config.limits_json or {}) if config is not None else {}
    accounting = raw.get("output_token_accounting")
    if accounting not in ACCOUNTING_VALUES:
        accounting = "provider_default"
    max_output = _stored_int(raw.get("max_output_tokens"))
    max_thinking = _stored_int(raw.get("max_thinking_tokens"))
    defaults = provider_budget_defaults(config.provider if config is not None else None)
    if max_output is None:
        max_output = defaults.get("max_output_tokens")
    if max_thinking is None:
        max_thinking = defaults.get("max_thinking_tokens")
    return {
        "output_token_accounting": accounting,
        "max_output_tokens": max_output,
        "max_thinking_tokens": max_thinking,
    }


def budget_identity(config: ModelConfig | None) -> dict[str, Any]:
    """The budget fields that make a preparation snapshot stale when changed."""

    raw = dict(config.limits_json or {}) if config is not None else {}
    return {key: raw.get(key) for key in BUDGET_KEYS if raw.get(key) is not None}


__all__ = [
    "ACCOUNTING_VALUES",
    "BUDGET_KEYS",
    "MAX_BUDGET_TOKENS",
    "MIN_BUDGET_TOKENS",
    "ModelLimitsError",
    "budget_identity",
    "normalize_limits",
    "provider_budget_defaults",
    "resolve_model_budget",
]

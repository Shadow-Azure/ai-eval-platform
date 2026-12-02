"""Issue #475: model output/thinking budget resolution."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.services.model_limits import (
    ModelLimitsError,
    normalize_limits,
    provider_budget_defaults,
    resolve_model_budget,
)


def config(provider: str, limits: dict | None = None):
    return SimpleNamespace(provider=provider, limits_json=limits or {})


def test_normalize_limits_keeps_unknown_keys_and_clears_empty_values() -> None:
    assert normalize_limits(
        {
            "output_token_accounting": "",
            "max_output_tokens": None,
            "max_thinking_tokens": None,
            "custom": 1,
        }
    ) == {"custom": 1}
    assert normalize_limits(
        {
            "output_token_accounting": "combined",
            "max_output_tokens": 131072,
            "max_thinking_tokens": 32768,
        }
    ) == {
        "output_token_accounting": "combined",
        "max_output_tokens": 131072,
        "max_thinking_tokens": 32768,
    }


@pytest.mark.parametrize(
    ("limits", "field"),
    [
        ({"output_token_accounting": "nope"}, "output_token_accounting"),
        ({"max_output_tokens": 1023}, "max_output_tokens"),
        ({"max_output_tokens": 262145}, "max_output_tokens"),
        ({"max_output_tokens": True}, "max_output_tokens"),
        ({"max_thinking_tokens": 4096}, "max_output_tokens"),
        (
            {
                "output_token_accounting": "combined",
                "max_output_tokens": 4096,
                "max_thinking_tokens": 4096,
            },
            "max_thinking_tokens",
        ),
    ],
)
def test_normalize_limits_rejects_invalid_budget(limits: dict, field: str) -> None:
    with pytest.raises(ModelLimitsError) as error:
        normalize_limits(limits)
    assert error.value.field == field


def test_resolve_applies_the_bailian_provider_default_only_when_empty() -> None:
    assert provider_budget_defaults("aliyun-bailian") == {
        "max_output_tokens": 131072,
        "max_thinking_tokens": 32768,
    }
    assert resolve_model_budget(config("aliyun-bailian")) == {
        "output_token_accounting": "provider_default",
        "max_output_tokens": 131072,
        "max_thinking_tokens": 32768,
    }
    assert resolve_model_budget(
        config(
            "aliyun-bailian",
            {"max_output_tokens": 65536, "max_thinking_tokens": 4096},
        )
    )["max_output_tokens"] == 65536
    # Every other provider keeps the historical runner default.
    assert resolve_model_budget(config("deepseek")) == {
        "output_token_accounting": "provider_default",
        "max_output_tokens": None,
        "max_thinking_tokens": None,
    }

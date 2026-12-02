"""freeze the model output/thinking budget on each run

Revision ID: 0038_model_budget
Revises: 0037_async_launch
Create Date: 2026-12-02

M8 (#475): output and thinking budgets belong to a model credential, but a
started evaluation must keep the values it was launched with. The run stores
the effective budget resolved from the credential (including the
aliyun-bailian provider default). An empty object keeps legacy rows on the
historical runner behaviour.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038_model_budget"
down_revision: str | None = "0037_async_launch"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    op.add_column(
        "eval_run",
        sa.Column(
            "model_limits_json",
            _JSON,
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("eval_run", "model_limits_json")

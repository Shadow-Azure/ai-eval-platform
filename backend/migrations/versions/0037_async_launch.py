"""asynchronous template launch jobs and progress read model

Revision ID: 0037_async_launch
Revises: 0036_image_prep_claim_lease
Create Date: 2026-12-01

M10 (#467): a template launch used to keep the HTTP request open while it
resolved assets, checked image readiness and created the run; a gateway read
timeout then answered 504 although the work continued. ``eval_launch`` is the
durable hand-off between the fast 202 response and the background executor:
it stores the idempotency key, the frozen template version, the request and
the per-phase timings/error so ``GET /api/v1/eval-launches/{id}`` can drive the
step modal. The asset snapshot gains ``request_digest`` so a repeated launch of
the same template returns the existing snapshot without another Git scan.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037_async_launch"
down_revision: str | None = "0036_image_prep_claim_lease"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    op.create_table(
        "eval_launch",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("tenant_id", sa.String(length=36), nullable=False),
        sa.Column("template_id", sa.String(length=36), nullable=False),
        sa.Column("template_version", sa.Integer(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("created_by", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=True),
        sa.Column("request_json", _JSON, nullable=False),
        sa.Column(
            "phase",
            sa.String(length=24),
            server_default="accepted",
            nullable=False,
        ),
        sa.Column("phase_timings_json", _JSON, nullable=False),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("error_details_json", _JSON, nullable=False),
        sa.Column(
            "retryable",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("run_id", sa.String(length=36), nullable=True),
        sa.Column("asset_json", _JSON, nullable=False),
        sa.Column("warnings_json", _JSON, nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenant.id"],
            name="fk_eval_launch_tenant_id_tenant",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "tenant_id",
            "created_by",
            "idempotency_key",
            name="uq_eval_launch_idempotency",
        ),
        sa.UniqueConstraint("tenant_id", "id", name="uq_eval_launch_tenant_id_id"),
        sa.CheckConstraint(
            "phase IN ('accepted','resolving_assets','checking_images',"
            "'creating_run','done','failed')",
            name="ck_eval_launch_phase",
        ),
    )
    op.create_index("ix_eval_launch_tenant_id", "eval_launch", ["tenant_id"])
    op.create_index("ix_eval_launch_template_id", "eval_launch", ["template_id"])
    op.create_index("ix_eval_launch_run_id", "eval_launch", ["run_id"])
    op.create_index(
        "ix_eval_launch_tenant_phase_created",
        "eval_launch",
        ["tenant_id", "phase", "created_at"],
    )
    op.create_index(
        "ix_eval_launch_template_created",
        "eval_launch",
        ["template_id", "created_at"],
    )

    op.add_column(
        "agent_asset_snapshot",
        sa.Column("request_digest", sa.String(length=80), nullable=True),
    )
    op.create_index(
        "ix_agent_asset_snapshot_source_request",
        "agent_asset_snapshot",
        ["source_id", "request_digest"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_agent_asset_snapshot_source_request",
        table_name="agent_asset_snapshot",
    )
    op.drop_column("agent_asset_snapshot", "request_digest")
    op.drop_index("ix_eval_launch_template_created", table_name="eval_launch")
    op.drop_index("ix_eval_launch_tenant_phase_created", table_name="eval_launch")
    op.drop_index("ix_eval_launch_run_id", table_name="eval_launch")
    op.drop_index("ix_eval_launch_template_id", table_name="eval_launch")
    op.drop_index("ix_eval_launch_tenant_id", table_name="eval_launch")
    op.drop_table("eval_launch")

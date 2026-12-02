"""per-image preparation stage progress for the readiness UI

Revision ID: 0039_image_prep_stage
Revises: 0038_model_budget
Create Date: 2026-12-02

#481: a 90-image queue behind one slow pull looked frozen because the ledger
only carried terminal states. The claimed row now carries the worker's current
stage (``pull`` | ``save`` | ``upload``), when that stage was last confirmed
alive, and the bytes known so far, so the launch modal can render live progress
and a queue ETA instead of a bare preparing count.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0039_image_prep_stage"
down_revision: str | None = "0038_model_budget"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "dataset_image_artifact",
        sa.Column("stage", sa.String(length=16), nullable=True),
    )
    op.add_column(
        "dataset_image_artifact",
        sa.Column("stage_updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "dataset_image_artifact",
        sa.Column("progress_bytes", sa.BigInteger(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("dataset_image_artifact", "progress_bytes")
    op.drop_column("dataset_image_artifact", "stage_updated_at")
    op.drop_column("dataset_image_artifact", "stage")

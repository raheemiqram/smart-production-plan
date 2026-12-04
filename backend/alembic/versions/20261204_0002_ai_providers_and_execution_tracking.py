"""AI providers (optional assistant), execution tracking on schedule items, user login metadata.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-04 19:06:30.020076+00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0002'
down_revision: str | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('ai_providers',
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('kind', sa.Enum('anthropic', 'openai', 'openai_compatible', name='ai_provider_kind'), nullable=False),
    sa.Column('model', sa.String(length=150), nullable=False),
    sa.Column('base_url', sa.String(length=500), nullable=True),
    sa.Column('api_key_encrypted', sa.Text(), nullable=True),
    sa.Column('api_key_hint', sa.String(length=20), nullable=True),
    sa.Column('max_output_tokens', sa.Integer(), nullable=False),
    sa.Column('system_prompt', sa.Text(), nullable=True),
    sa.Column('is_active', sa.Boolean(), nullable=False),
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_providers')),
    sa.UniqueConstraint('name', name=op.f('uq_ai_providers_name'))
    )
    op.create_index('uq_one_active_ai_provider', 'ai_providers', ['is_active'], unique=True, postgresql_where=sa.text('is_active'))
    op.add_column('schedule_items', sa.Column('actual_start_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('schedule_items', sa.Column('actual_end_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('schedule_items', sa.Column('completed_quantity', sa.Integer(), server_default='0', nullable=False))
    op.add_column('users', sa.Column('organization', sa.String(length=150), nullable=True))
    op.add_column('users', sa.Column('last_login_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('users', 'last_login_at')
    op.drop_column('users', 'organization')
    op.drop_column('schedule_items', 'completed_quantity')
    op.drop_column('schedule_items', 'actual_end_at')
    op.drop_column('schedule_items', 'actual_start_at')
    op.drop_index('uq_one_active_ai_provider', table_name='ai_providers', postgresql_where=sa.text('is_active'))
    op.drop_table('ai_providers')
    sa.Enum(name='ai_provider_kind').drop(op.get_bind(), checkfirst=True)

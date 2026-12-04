"""Multi-tenant SaaS: organisations, organization_id on every tenant table, per-company uniqueness.

Existing single-company data (if any) is moved into a "Default Company" organisation so an
upgrade keeps working without manual steps.

Revision ID: 0003
Revises: 0002
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Tables owned by a company. Users and audit_logs stay nullable for platform-level rows.
TENANT_TABLES = [
    "factory_config", "products", "routing_operations", "machines", "shifts", "workers",
    "maintenance_windows", "materials", "product_materials", "production_orders",
    "planning_snapshots", "scenarios", "optimisation_runs", "schedules", "schedule_items",
    "approval_records", "execution_exceptions", "notifications", "ai_providers",
]
NULLABLE_TENANT_TABLES = ["users", "audit_logs"]
# (table, column) that were globally unique and become unique per company
CODE_INDEXES = [("products", "code"), ("machines", "code"), ("workers", "code"), ("materials", "code"),
                ("production_orders", "code")]
INDUSTRY = sa.Enum("furniture", "metal_fabrication", "food_beverage", "apparel", "blank", name="industry")


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'platform_admin' BEFORE 'admin'")

    op.create_table(
        "organizations",
        sa.Column("name", sa.String(150), nullable=False),
        sa.Column("slug", sa.String(60), nullable=False),
        sa.Column("industry", INDUSTRY, nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("country", sa.String(80), nullable=True),
        sa.Column("plan", sa.String(30), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_organizations")),
    )
    op.create_index("ix_organizations_slug", "organizations", ["slug"], unique=True)

    # Existing installation -> one default company that owns everything.
    op.execute("""
        INSERT INTO organizations (id, name, slug, industry, timezone, plan, is_active)
        SELECT gen_random_uuid(), COALESCE((SELECT name FROM factory_config LIMIT 1), 'Default Company'),
               'default', 'blank', COALESCE((SELECT timezone FROM factory_config LIMIT 1), 'UTC'), 'standard', true
        WHERE EXISTS (SELECT 1 FROM users) OR EXISTS (SELECT 1 FROM factory_config)
    """)
    default_org = "(SELECT id FROM organizations WHERE slug = 'default')"

    op.alter_column("users", "organization", new_column_name="department")
    op.execute("ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable")
    for table in TENANT_TABLES + NULLABLE_TENANT_TABLES:
        op.add_column(table, sa.Column("organization_id", sa.UUID(), nullable=True))
        op.execute(f"UPDATE {table} SET organization_id = {default_org}")
        if table in TENANT_TABLES:
            op.alter_column(table, "organization_id", nullable=False)
        op.create_index(f"ix_{table}_organization_id", table, ["organization_id"])
        op.create_foreign_key(f"fk_{table}_organization_id_organizations", table, "organizations",
                              ["organization_id"], ["id"], ondelete="CASCADE")
    op.execute("ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable")

    for table, column in CODE_INDEXES:
        op.drop_index(f"ix_{table}_{column}", table_name=table)
        op.create_index(f"ix_{table}_{column}", table, [column])
        op.create_unique_constraint(f"uq_{table}_org_{column}", table, ["organization_id", column])
    op.drop_constraint("uq_shifts_name", "shifts", type_="unique")
    op.create_unique_constraint("uq_shifts_org_name", "shifts", ["organization_id", "name"])
    op.drop_constraint("uq_ai_providers_name", "ai_providers", type_="unique")
    op.create_unique_constraint("uq_ai_providers_org_name", "ai_providers", ["organization_id", "name"])
    op.create_unique_constraint("uq_factory_config_organization", "factory_config", ["organization_id"])

    op.drop_index("uq_one_published_per_scope", table_name="schedules")
    op.create_index("uq_one_published_per_scope", "schedules", ["organization_id", "scope"], unique=True,
                    postgresql_where=sa.text("status = 'published'"))
    op.drop_index("uq_one_active_ai_provider", table_name="ai_providers")
    op.create_index("uq_one_active_ai_provider", "ai_providers", ["organization_id"], unique=True,
                    postgresql_where=sa.text("is_active"))


def downgrade() -> None:
    # Only safe while a single company exists; the enum value 'platform_admin' cannot be removed.
    op.execute("DELETE FROM users WHERE role = 'platform_admin'")
    op.drop_index("uq_one_active_ai_provider", table_name="ai_providers")
    op.create_index("uq_one_active_ai_provider", "ai_providers", ["is_active"], unique=True,
                    postgresql_where=sa.text("is_active"))
    op.drop_index("uq_one_published_per_scope", table_name="schedules")
    op.create_index("uq_one_published_per_scope", "schedules", ["scope"], unique=True,
                    postgresql_where=sa.text("status = 'published'"))
    op.drop_constraint("uq_factory_config_organization", "factory_config", type_="unique")
    op.drop_constraint("uq_ai_providers_org_name", "ai_providers", type_="unique")
    op.create_unique_constraint("uq_ai_providers_name", "ai_providers", ["name"])
    op.drop_constraint("uq_shifts_org_name", "shifts", type_="unique")
    op.create_unique_constraint("uq_shifts_name", "shifts", ["name"])
    for table, column in CODE_INDEXES:
        op.drop_constraint(f"uq_{table}_org_{column}", table, type_="unique")
        op.drop_index(f"ix_{table}_{column}", table_name=table)
        op.create_index(f"ix_{table}_{column}", table, [column], unique=True)
    for table in TENANT_TABLES + NULLABLE_TENANT_TABLES:
        op.drop_constraint(f"fk_{table}_organization_id_organizations", table, type_="foreignkey")
        op.drop_index(f"ix_{table}_organization_id", table_name=table)
        op.drop_column(table, "organization_id")
    op.alter_column("users", "department", new_column_name="organization")
    op.drop_index("ix_organizations_slug", table_name="organizations")
    op.drop_table("organizations")
    INDUSTRY.drop(op.get_bind(), checkfirst=True)

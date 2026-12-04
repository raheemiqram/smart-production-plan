"""Import every model so SQLAlchemy metadata (and Alembic) sees all tables."""
from app.models.ai import AIProvider
from app.models.operations import AuditLog, ExecutionException, Notification
from app.models.organization import Organization
from app.models.planning import (
    FactoryConfig,
    Machine,
    MaintenanceWindow,
    Material,
    Product,
    ProductionOrder,
    ProductMaterial,
    RoutingOperation,
    Shift,
    Worker,
)
from app.models.scheduling import (
    ApprovalRecord,
    OptimisationRun,
    PlanningSnapshot,
    Scenario,
    Schedule,
    ScheduleItem,
)
from app.models.user import User

__all__ = [
    "AIProvider", "ApprovalRecord", "AuditLog", "ExecutionException", "FactoryConfig", "Machine",
    "MaintenanceWindow", "Material", "Notification", "OptimisationRun", "Organization", "PlanningSnapshot",
    "Product", "ProductMaterial", "ProductionOrder", "RoutingOperation", "Scenario",
    "Schedule", "ScheduleItem", "Shift", "User", "Worker",
]

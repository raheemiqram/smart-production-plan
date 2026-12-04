"""All domain enumerations in one place (shared by models, schemas and UI)."""
from enum import StrEnum


class Role(StrEnum):
    PLATFORM_ADMIN = "platform_admin"   # SaaS operator: manages companies, never sees their planning data
    ADMIN = "admin"                     # company administrator
    PLANNER = "planner"
    MANAGER = "manager"
    SUPERVISOR = "supervisor"


class OrderStatus(StrEnum):
    OPEN = "open"
    PLANNED = "planned"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class DowntimeKind(StrEnum):
    PLANNED = "planned"
    BREAKDOWN = "breakdown"
    CALIBRATION = "calibration"


class RunStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"


class SolverOutcome(StrEnum):
    OPTIMAL = "optimal"
    FEASIBLE = "feasible"
    INFEASIBLE = "infeasible"
    UNKNOWN = "unknown"  # time limit hit without any solution
    INVALID_INPUT = "invalid_input"
    ERROR = "error"


class ScheduleStatus(StrEnum):
    GENERATED = "generated"
    PENDING_APPROVAL = "pending_approval"
    APPROVED = "approved"
    REJECTED = "rejected"
    PUBLISHED = "published"
    SUPERSEDED = "superseded"


class ApprovalAction(StrEnum):
    SUBMIT = "submit"
    APPROVE = "approve"
    REJECT = "reject"
    PUBLISH = "publish"


class ItemStatus(StrEnum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    DONE = "done"
    BLOCKED = "blocked"


class ExceptionType(StrEnum):
    MACHINE_BREAKDOWN = "machine_breakdown"
    WORKFORCE_SHORTAGE = "workforce_shortage"
    MATERIAL_SHORTAGE = "material_shortage"
    QUALITY_ISSUE = "quality_issue"
    OTHER = "other"


class Severity(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class ExceptionStatus(StrEnum):
    OPEN = "open"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class ScenarioChangeType(StrEnum):
    MACHINE_DOWNTIME = "machine_downtime"
    SHIFT_REDUCTION = "shift_reduction"
    PRIORITY_CHANGE = "priority_change"
    URGENT_ORDER = "urgent_order"
    MATERIAL_DELAY = "material_delay"


class AIProviderKind(StrEnum):
    ANTHROPIC = "anthropic"                  # Claude via the official Anthropic SDK
    OPENAI = "openai"                        # OpenAI via the official OpenAI SDK
    OPENAI_COMPATIBLE = "openai_compatible"  # Azure OpenAI, Gemini, Groq, OpenRouter, Ollama, vLLM...


class Industry(StrEnum):
    """Starter templates for a new company workspace."""

    FURNITURE = "furniture"
    METAL_FABRICATION = "metal_fabrication"
    FOOD_BEVERAGE = "food_beverage"
    APPAREL = "apparel"
    BLANK = "blank"

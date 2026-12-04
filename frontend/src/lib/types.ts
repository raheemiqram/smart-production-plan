// Types mirror docs/openapi.json (components.schemas). Keep field names exact.
export type Role = "platform_admin" | "admin" | "planner" | "manager" | "supervisor";
export type UUID = string;
export type ISODate = string;

export interface Page<T> { items: T[]; total: number; limit: number; offset: number }
export interface TokenPair { access_token: string; refresh_token: string; token_type?: string }
export interface OrganizationRef { id: UUID; name: string; slug: string; industry: string; timezone: string }
export interface Me {
  id: UUID; email: string; full_name: string; role: Role; is_active: boolean; created_at: ISODate; updated_at: ISODate;
  organization_id?: UUID | null; department?: string | null; last_login_at?: ISODate | null;
  permissions: string[]; organization?: OrganizationRef | null;
}
export interface UserRead {
  id: UUID; email: string; full_name: string; role: Role; is_active: boolean; created_at: ISODate; updated_at: ISODate;
  organization_id?: UUID | null; department?: string | null; last_login_at?: ISODate | null;
}
interface Stamped { id: UUID; created_at: ISODate; updated_at: ISODate }
export interface Product extends Stamped { code: string; name: string; unit: string; description?: string | null }
export interface RoutingOperation extends Stamped {
  product_id: UUID; sequence: number; name: string; machine_type: string; setup_minutes: number;
  run_minutes_per_unit: number; required_skill?: string | null;
}
export interface BomLine extends Stamped { product_id: UUID; material_id: UUID; qty_per_unit: number }
export interface Machine extends Stamped { code: string; name: string; machine_type: string; capacity: number; is_active: boolean }
export interface Shift extends Stamped { name: string; start_time: string; end_time: string; days_of_week: number[] }
export interface Worker extends Stamped { code: string; name: string; skills: string[]; shift_id?: UUID | null; is_active: boolean }
export type DowntimeKind = "planned" | "breakdown" | "calibration";
export interface MaintenanceWindow extends Stamped { machine_id: UUID; start_at: ISODate; end_at: ISODate; kind: DowntimeKind; notes?: string | null }
export interface Material extends Stamped {
  code: string; name: string; unit: string; on_hand_qty: number; incoming_qty: number; incoming_at?: ISODate | null;
}
export type OrderStatus = "open" | "planned" | "in_progress" | "completed" | "cancelled";
export interface ProductionOrder extends Stamped {
  code: string; product_id: UUID; quantity: number; priority: number; due_at: ISODate; release_at?: ISODate | null;
  status: OrderStatus; customer?: string | null;
}
export interface ValidationIssue { severity: string; entity: string; entity_ref: string; message: string }
export interface ValidationReport { valid: boolean; errors: number; warnings: number; issues: ValidationIssue[] }
export interface ImportEntity { entity: string; columns: string[] }
export interface ImportRowError { line: number; errors: string[]; row: Record<string, string> }
export interface ImportResult { entity: string; created: number; updated: number; errors: ImportRowError[]; dry_run: boolean; valid_rows: number }
export interface FactoryConfig extends Stamped {
  name: string; timezone: string; default_horizon_days: number; solver_time_limit_seconds: number;
  weight_tardiness: number; weight_makespan: number; enforce_workforce: boolean; enforce_materials: boolean;
  auto_reoptimise: boolean; target_units_per_day: number;
}
export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type SolverOutcome = "optimal" | "feasible" | "infeasible" | "unknown" | "invalid_input" | "error";
export type Objective = "min_lateness" | "max_throughput" | "balance_utilisation";
export interface RunCreate {
  objective?: Objective; min_priority?: number; horizon_start?: ISODate | null; horizon_days?: number | null;
  time_limit_seconds?: number | null; name?: string | null;
}
export interface Run extends Stamped {
  status: RunStatus; outcome: SolverOutcome | null; horizon_start: ISODate; horizon_end: ISODate;
  params: { name?: string | null; objective?: Objective; orders?: number; warnings?: string[]; min_priority?: number; [k: string]: unknown };
  trigger: string; scenario_id: UUID | null; initiated_by_id: UUID | null; started_at: ISODate | null; finished_at: ISODate | null;
  objective_value: number | null; diagnostics: Record<string, unknown>; error: string | null; schedule_id?: UUID | null;
}
export type ScheduleStatus = "generated" | "pending_approval" | "approved" | "rejected" | "published" | "superseded";
export interface KpiSummary { key: string; label: string; unit: string; value: number; basis?: string; period?: string; higher_is_better: boolean }
export interface ScheduleKpis {
  orders?: { order_id: UUID; order_code: string; finish_min: number; lateness_hours: number }[];
  summary?: KpiSummary[];
  machines?: { machine_id: UUID; machine_code: string; busy_hours: number; utilisation_pct: number }[];
  unscheduled?: unknown[];
}
export interface ScheduleSummary extends Stamped {
  name: string; version: number; scope: string; status: ScheduleStatus; run_id: UUID; scenario_id: UUID | null;
  horizon_start: ISODate; horizon_end: ISODate; kpis: ScheduleKpis; submitted_at: ISODate | null; decided_at: ISODate | null;
  published_at: ISODate | null; lock_version: number;
}
export type ItemStatus = "pending" | "in_progress" | "done" | "blocked";
export interface ScheduleItem {
  id: UUID; order_id: UUID; operation_id: UUID; machine_id: UUID; worker_id: UUID | null; start_at: ISODate; end_at: ISODate;
  order_code: string; product_code: string; operation_name: string; machine_code: string; worker_name: string | null;
  quantity: number; status: ItemStatus; actual_start_at?: ISODate | null; actual_end_at?: ISODate | null; completed_quantity: number;
}
export interface Approval { id: UUID; actor_id: UUID | null; actor_name: string; action: "submit" | "approve" | "reject" | "publish"; reason: string | null; created_at: ISODate }
export interface ScheduleDetail extends ScheduleSummary { items: ScheduleItem[]; approvals: Approval[] }
export interface ComparisonRow { key: string; label: string; unit: string; baseline: number | null; value: number; delta: number | null; improved: boolean | null; higher_is_better: boolean }
export interface Comparison { baseline_schedule_id: UUID | null; candidate_schedule_id: UUID; rows: ComparisonRow[] }
export type ScenarioChangeType = "machine_downtime" | "shift_reduction" | "priority_change" | "urgent_order" | "material_delay";
export type ScenarioChange =
  | { type: "machine_downtime"; machine_id: UUID; start_at: ISODate; end_at: ISODate }
  | { type: "shift_reduction"; shift_id: UUID; workers_removed: number }
  | { type: "priority_change"; order_id: UUID; priority: number; due_at?: ISODate | null }
  | { type: "urgent_order"; product_id: UUID; quantity: number; due_at: ISODate; priority?: number; code?: string }
  | { type: "material_delay"; material_id: UUID; new_incoming_at: ISODate };
export interface Scenario extends Stamped {
  name: string; description: string | null; changes: ScenarioChange[]; base_schedule_id: UUID | null;
  created_by_id: UUID | null; latest_run?: Run | null;
}
export type ExceptionType = "machine_breakdown" | "workforce_shortage" | "material_shortage" | "quality_issue" | "other";
export type Severity = "low" | "medium" | "high" | "critical";
export type ExceptionStatus = "open" | "acknowledged" | "resolved";
export interface ExecException extends Stamped {
  schedule_item_id?: UUID | null; machine_id?: UUID | null; type: ExceptionType; severity: Severity; title: string;
  description?: string | null; schedule_id: UUID | null; status: ExceptionStatus; reported_by_id: UUID | null;
  reported_by_name: string; resolved_by_id: UUID | null; resolution_note: string | null; resolved_at: ISODate | null;
}
export interface NotificationRead { id: UUID; type: string; title: string; message: string; link: string | null; is_read: boolean; created_at: ISODate }
export interface AuditEntry {
  id: UUID; actor_id: UUID | null; actor_label: string; action: string; entity_type: string; entity_id: string | null;
  summary: string | null; changes: Record<string, unknown>; ip_address?: string | null; created_at: ISODate;
}
export interface ScheduleRef {
  id: UUID; name: string; version: number; status: ScheduleStatus; published_at: ISODate | null; submitted_at: ISODate | null;
  kpis: KpiSummary[]; horizon_start: ISODate; horizon_end: ISODate;
}
export interface DashItem {
  id: UUID; order_code: string; product_code: string; operation_name: string; machine_code: string; machine_id: UUID;
  worker_name: string | null; quantity: number; completed_quantity: number; start_at: ISODate; end_at: ISODate; status: ItemStatus;
}
export interface DashboardStats {
  role: string; generated_at: ISODate;
  counters: {
    open_exceptions: number; pending_approvals: number; candidates: number; active_runs: number; active_orders: number;
    new_orders_this_week: number; orders_at_risk: number; utilisation: number | null; on_time_rate: number | null;
    target_attainment: number | null; scheduled_operations: number; operations_today: number;
    approved_this_month: number; rejected_this_month: number; users: number; active_users: number;
  };
  published_schedule: ScheduleRef | null;
  recent_runs: { id: UUID; status: RunStatus; outcome: SolverOutcome | null; trigger: string; created_at: ISODate; name: string | null }[];
  open_exceptions: { id: UUID; title: string; type: ExceptionType; severity: Severity; status: ExceptionStatus; reported_by_name: string; created_at: ISODate }[];
  pending_approvals: ScheduleRef[];
  machine_availability: { total: number; available: number; maintenance: number; unavailable: number } | null;
  schedule_preview: DashItem[];
  performance: { date: string; planned: number; completed: number }[];
  upcoming_maintenance: { id: UUID; machine_code: string; machine_name: string; kind: DowntimeKind; notes: string | null; start_at: ISODate; end_at: ISODate; active: boolean }[];
  recent_activity: { id: UUID; action: string; title: string; actor: string; entity_type: string; entity_id: string | null; summary: string | null; created_at: ISODate }[];
  at_risk_orders: string[];
  today: { total: number; done: number; progress_pct: number | null; current_task: DashItem | null; up_next: DashItem[] } | null;
  users: {
    total: number; active: number; new_this_month: number; pending_requests: number; role_distribution: Record<string, number>;
    pending_list: { id: UUID; full_name: string; email: string; role: Role; department: string | null; created_at: ISODate }[];
  } | null;
}
export interface ReportSummary {
  generated_at: ISODate; period_days: number;
  kpis: { schedule_adherence: number | null; utilisation: number | null; on_time_delivery: number | null; throughput_units: number; planned_operations: number; completed_operations: number };
  trend: { date: string; planned: number; completed: number }[];
  order_status_mix: { total: number; on_track: number; at_risk: number; late: number; pending: number };
  machine_utilisation: { machine_id: UUID; machine_code: string; busy_hours: number; utilisation_pct: number }[];
  published_schedule: ScheduleRef | null;
}
export type AIProviderKind = "anthropic" | "openai" | "openai_compatible";
export interface AIStatus { enabled: boolean; provider?: string | null; model?: string | null }
export interface AIPreset { kind: AIProviderKind; label: string; model: string; base_url: string | null; models: string[] }
export interface AIProvider extends Stamped {
  name: string; kind: AIProviderKind; model: string; base_url: string | null; max_output_tokens: number;
  system_prompt: string | null; is_active: boolean; api_key_hint: string | null;
}
export interface TestResult { ok: boolean; message: string; model?: string | null }
export interface ChatTurn { role: "user" | "assistant"; content: string }
export interface ChatResponse { reply: string; provider: string; model: string }
export type Industry = "furniture" | "metal_fabrication" | "food_beverage" | "apparel" | "blank";
export interface Template { industry: Industry; label: string; description: string; machines: number; products: number; sample_orders: number }
export interface PlatformStats {
  organizations: number; active_organizations: number; users: number; pending_users: number;
  schedules_published: number; runs_last_7_days: number; by_industry: Record<string, number>;
}
export interface Organization {
  id: UUID; name: string; slug: string; industry: Industry; timezone: string; country: string | null; plan: string;
  is_active: boolean; created_at: ISODate; users: number; active_users: number; open_orders: number; machines: number;
  last_activity_at: ISODate | null;
}

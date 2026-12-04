import { useEffect, useMemo, useState, type ReactNode } from "react";

type Role = "Planner" | "Manager" | "Supervisor" | "Administrator";
type View =
  | "login"
  | "register"
  | "register-success"
  | "forgot"
  | "forgot-success"
  | "dashboard"
  | "orders"
  | "products"
  | "resources"
  | "import"
  | "schedule"
  | "scenarios"
  | "approvals"
  | "reports"
  | "notifications"
  | "settings"
  | "users"
  | "audit"
  | "supervisor-schedule"
  | "exceptions";

type IconName =
  | "grid" | "orders" | "route" | "machine" | "upload" | "calendar" | "flask"
  | "check" | "chart" | "bell" | "spark" | "settings" | "users" | "audit"
  | "menu" | "search" | "plus" | "arrow" | "clock" | "alert" | "close"
  | "eye" | "download" | "filter" | "logout" | "send" | "factory" | "wrench";

const paths: Record<IconName, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  orders: <><path d="M6 3h12v18H6z"/><path d="M9 7h6M9 11h6M9 15h4"/></>,
  route: <><circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 6h5a3 3 0 0 1 3 3v0a3 3 0 0 1-3 3h-2a3 3 0 0 0-3 3v1"/></>,
  machine: <><path d="M4 20V9l5 3V9l5 3V4h4v16z"/><path d="M8 20v-4h3v4"/></>,
  upload: <><path d="M12 16V4m0 0L7 9m5-5 5 5"/><path d="M4 16v4h16v-4"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18"/></>,
  flask: <><path d="M9 3h6m-5 0v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M8 15h8"/></>,
  check: <><path d="m5 12 4 4L19 6"/></>,
  chart: <><path d="M4 20V10m6 10V4m6 16v-7m4 7H2"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  spark: <><path d="m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5zM5 16l.8 2.2L8 19l-2.2.8L5 22l-.8-2.2L2 19l2.2-.8z"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></>,
  audit: <><path d="M9 11l2 2 4-4"/><circle cx="12" cy="12" r="9"/><path d="M12 3v2m9 7h-2M5 12H3m9 7v2"/></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  arrow: <><path d="M5 12h14m-5-5 5 5-5 5"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  alert: <><path d="M12 3 2.5 20h19z"/><path d="M12 9v4m0 3h.01"/></>,
  close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/></>,
  download: <><path d="M12 4v12m0 0 5-5m-5 5-5-5M4 20h16"/></>,
  filter: <><path d="M4 5h16M7 12h10m-7 7h4"/></>,
  logout: <><path d="M10 17l5-5-5-5m5 5H3"/><path d="M14 4h6v16h-6"/></>,
  send: <><path d="m3 3 18 9-18 9 3-9zM6 12h15"/></>,
  factory: <><path d="M3 21V9l6 3V9l6 3V4h5v17z"/></>,
  wrench: <><path d="M14 7a5 5 0 0 0-6.8 6.5L3 17.7 6.3 21l4.2-4.2A5 5 0 0 0 17 10l-3 3-3-3z"/></>,
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Text({ as = "div", className = "", children }: { as?: "div" | "span" | "p"; className?: string; children: ReactNode }) {
  const Tag = as;
  return <Tag className={className}>{children}</Tag>;
}

function Button({ children, variant = "primary", icon, className = "", onClick, type = "button", disabled = false }: {
  children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; icon?: IconName;
  className?: string; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean;
}) {
  return <button type={type} disabled={disabled} onClick={onClick} className={`btn btn-${variant} ${className}`}>{icon && <Icon name={icon}/>}<span>{children}</span></button>;
}

function Field({ label, placeholder, type = "text", error, value, onChange, children }: {
  label: string; placeholder?: string; type?: string; error?: string; value?: string;
  onChange?: (v: string) => void; children?: ReactNode;
}) {
  return <label className="field"><span className="field-label">{label}</span><div className={`field-box ${error ? "field-error" : ""}`}><input type={type} placeholder={placeholder} value={value} onChange={(e) => onChange?.(e.target.value)}/>{children}</div>{error && <span className="error-text"><Icon name="alert" size={14}/>{error}</span>}</label>;
}

function SelectField({ label, value, onChange, options }: { label?: string; value?: string; onChange?: (v: string) => void; options: string[] }) {
  return <label className="field"><span className={label ? "field-label" : "sr-only"}>{label || "Select option"}</span><select className="select" value={value} onChange={(e) => onChange?.(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select></label>;
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "success" | "warning" | "danger" | "info" | "neutral" | "purple" }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="page-title"><div><Text className="eyebrow">DevPlanner workspace</Text><Text className="title">{title}</Text>{subtitle && <Text className="subtitle">{subtitle}</Text>}</div>{action && <div className="page-actions">{action}</div>}</div>;
}

const ordersSeed = [
  { id: "ORD-001", product: "Wooden Tables", qty: 100, due: "12 Jun 2025", priority: "High", status: "At risk" },
  { id: "ORD-002", product: "Wooden Chairs", qty: 50, due: "14 Jun 2025", priority: "Medium", status: "Scheduled" },
  { id: "ORD-003", product: "Oak Cabinets", qty: 20, due: "16 Jun 2025", priority: "Low", status: "In production" },
  { id: "ORD-004", product: "Office Desks", qty: 40, due: "18 Jun 2025", priority: "Medium", status: "Pending" },
  { id: "ORD-005", product: "Shelving Units", qty: 65, due: "20 Jun 2025", priority: "High", status: "Scheduled" },
];

const roleViews: Record<Role, { label: string; view: View; icon: IconName }[]> = {
  Planner: [
    { label: "Dashboard", view: "dashboard", icon: "grid" }, { label: "Production Orders", view: "orders", icon: "orders" },
    { label: "Products & Routings", view: "products", icon: "route" }, { label: "Resources", view: "resources", icon: "machine" },
    { label: "Planning Data Import", view: "import", icon: "upload" }, { label: "Schedule Optimisation", view: "schedule", icon: "calendar" },
    { label: "What-if Scenarios", view: "scenarios", icon: "flask" }, { label: "Schedule Approvals", view: "approvals", icon: "check" },
    { label: "Reports & KPIs", view: "reports", icon: "chart" }, { label: "Notifications", view: "notifications", icon: "bell" },
  ],
  Manager: [
    { label: "Manager Dashboard", view: "dashboard", icon: "grid" }, { label: "Pending Approvals", view: "approvals", icon: "check" },
    { label: "Production Orders", view: "orders", icon: "orders" }, { label: "Reports & KPIs", view: "reports", icon: "chart" },
    { label: "Notifications", view: "notifications", icon: "bell" },
  ],
  Supervisor: [
    { label: "Supervisor Home", view: "dashboard", icon: "grid" }, { label: "Approved Schedule", view: "supervisor-schedule", icon: "calendar" },
    { label: "Report Exception", view: "exceptions", icon: "alert" }, { label: "Notifications", view: "notifications", icon: "bell" },
  ],
  Administrator: [
    { label: "Admin Dashboard", view: "dashboard", icon: "grid" }, { label: "User Management", view: "users", icon: "users" },
    { label: "Configuration", view: "settings", icon: "settings" }, { label: "Audit Log", view: "audit", icon: "audit" },
  ],
};

function Logo({ dark = false }: { dark?: boolean }) {
  return <div className={`logo ${dark ? "logo-dark" : ""}`}><span className="logo-mark"><Icon name="factory" size={20}/></span><span><b>DevPlanner</b><small>Smart production planning</small></span></div>;
}

function AuthShell({ children, quote }: { children: ReactNode; quote: string }) {
  return <main className="auth-layout"><section className="auth-brand"><Logo dark/><div className="auth-message"><Badge tone="info">Production intelligence</Badge><Text className="auth-hero">Plan confidently.<br/>Produce efficiently.</Text><Text className="auth-copy">{quote}</Text><div className="auth-stat-row"><div><b>92%</b><span>Schedule adherence</span></div><div><b>18%</b><span>Less idle time</span></div></div></div><Text className="auth-foot">University of Moratuwa · Team DevMatrix · Nagarro collaboration</Text></section><section className="auth-form-wrap">{children}</section></main>;
}

function roleFromEmail(email: string): Role {
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail.startsWith("admin")) return "Administrator";
  if (normalizedEmail.startsWith("manager")) return "Manager";
  if (normalizedEmail.startsWith("supervisor")) return "Supervisor";
  return "Planner";
}

function Login({ go, signIn }: { go: (v: View) => void; signIn: (email: string) => void }) {
  const [email, setEmail] = useState("planner@devplanner.demo");
  const [password, setPassword] = useState("demo1234");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const submit = () => { if (!email.includes("@") || password.length < 6) setError("Enter a valid email and password."); else signIn(email); };
  return <AuthShell quote="A unified planning workspace for optimized schedules, faster decisions, and resilient factory operations."><div className="auth-card"><div className="mobile-auth-logo"><Logo/></div><Text className="auth-title">Welcome back</Text><Text className="auth-subtitle">Sign in to continue to the dashboard assigned to your account.</Text><div className="form-stack"><Field label="Work email address" type="email" value={email} onChange={setEmail} placeholder="name@company.com"/><Field label="Password" type={show ? "text" : "password"} value={password} onChange={setPassword} error={error}><button className="input-action" onClick={() => setShow(!show)} type="button" aria-label="Toggle password visibility"><Icon name="eye"/></button></Field><div className="form-row"><label className="checkbox"><input type="checkbox" defaultChecked/><span>Remember me</span></label><button className="text-link" onClick={() => go("forgot")}>Forgot password?</button></div><Button onClick={submit} className="btn-block">Sign In <Icon name="arrow"/></Button></div><Text className="auth-switch">Don't have an account? <button onClick={() => go("register")}>Register here</button></Text><div className="demo-note"><Icon name="spark"/><span><b>Prototype access</b> The demo account email determines the initial dashboard. Production access requires backend-authenticated roles and authorization.</span></div></div></AuthShell>;
}

function Register({ go }: { go: (v: View) => void }) {
  const [agreed, setAgreed] = useState(false);
  return <AuthShell quote="Join a controlled planning environment. Access and privileged roles are reviewed by an administrator."><div className="auth-card auth-card-wide"><div className="mobile-auth-logo"><Logo/></div><button className="back-link" onClick={() => go("login")}>← Back to sign in</button><Text className="auth-title">Request access</Text><Text className="auth-subtitle">Create a basic account. Planner and administrator privileges are assigned after review.</Text><div className="form-grid"><Field label="Full name" placeholder="e.g. Amaya Perera"/><Field label="Work email address" type="email" placeholder="name@company.com"/><Field label="Organization / factory" placeholder="Factory name (optional)"/><Field label="Password" type="password" placeholder="Minimum 8 characters"/><Field label="Confirm password" type="password" placeholder="Repeat your password"/></div><div className="password-guide"><b>Password requirements</b><span>8+ characters · one number · one uppercase letter</span></div><label className="checkbox terms"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)}/><span>I agree to the Terms of Use and Privacy Notice.</span></label><Button disabled={!agreed} onClick={() => go("register-success")} className="btn-block">Request Access</Button><Text className="auth-switch">Already have an account? <button onClick={() => go("login")}>Sign in</button></Text></div></AuthShell>;
}

function AuthSuccess({ type, go }: { type: "register" | "forgot"; go: (v: View) => void }) {
  return <AuthShell quote="Secure, role-aware access keeps planning decisions and production records protected."><div className="auth-card success-card"><span className="success-icon"><Icon name={type === "register" ? "check" : "send"} size={30}/></span><Text className="auth-title">{type === "register" ? "Request received" : "Check your inbox"}</Text><Text className="auth-subtitle">{type === "register" ? "Your account request is pending administrator approval. We'll email you when access is ready." : "We've sent password reset instructions to the email address provided. The link expires in 30 minutes."}</Text><div className="notice"><Icon name="clock"/><span>{type === "register" ? "Typical review time: 1 business day" : "Didn't receive it? Check spam or request another link."}</span></div><Button onClick={() => go("login")} className="btn-block">Back to Login</Button></div></AuthShell>;
}

function Forgot({ go }: { go: (v: View) => void }) {
  return <AuthShell quote="Recover access securely without contacting your production planning team."><div className="auth-card"><button className="back-link" onClick={() => go("login")}>← Back to login</button><Text className="auth-title">Reset your password</Text><Text className="auth-subtitle">Enter your work email and we'll send secure reset instructions.</Text><div className="form-stack"><Field label="Work email address" type="email" placeholder="name@company.com"/><Button onClick={() => go("forgot-success")} className="btn-block">Send Reset Link</Button></div></div></AuthShell>;
}

function Sidebar({ role, setRole, view, go, open, close, logout, openAI }: {
  role: Role; setRole: (r: Role) => void; view: View; go: (v: View) => void; open: boolean; close: () => void; logout: () => void; openAI: () => void;
}) {
  return <><div className={`sidebar-scrim ${open ? "show" : ""}`} onClick={close}/><aside className={`sidebar ${open ? "open" : ""}`}><div className="sidebar-top"><Logo dark/><button className="sidebar-close" onClick={close}><Icon name="close"/></button></div><nav className="nav-list">{roleViews[role].map((item) => <button key={item.view + item.label} className={view === item.view ? "active" : ""} onClick={() => { go(item.view); close(); }}><Icon name={item.icon}/><span>{item.label}</span>{item.view === "approvals" && role === "Manager" && <small>3</small>}</button>)}<button onClick={openAI}><Icon name="spark"/><span>AI Assistant</span></button></nav><div className="sidebar-bottom"><div className="role-switch"><span>Demo Mode — Switch Role</span><select value={role} onChange={(e) => { setRole(e.target.value as Role); go("dashboard"); }}><option>Planner</option><option>Manager</option><option>Supervisor</option><option>Administrator</option></select><small>Prototype demonstration only</small><small className="demo-auth-note">Hidden for normal users; production roles must be enforced by the backend.</small></div><button className="profile-mini" onClick={() => go("settings")}><span>AP</span><div><b>Amaya Perera</b><small>{role}</small></div><Icon name="settings" size={16}/></button><button className="logout-btn" onClick={logout}><Icon name="logout"/><span>Log out</span></button></div></aside></>;
}

function Header({ toggle, role, go, openAI }: { toggle: () => void; role: Role; go: (v: View) => void; openAI: () => void }) {
  return <header className="topbar"><button className="menu-btn" onClick={toggle}><Icon name="menu"/></button><div className="header-context"><Icon name="factory"/><span>Moratuwa Demo Factory</span><Badge tone="success">Live plan</Badge></div><div className="header-actions"><button className="ai-header" onClick={openAI}><Icon name="spark"/><span>Ask DevPlanner AI</span></button><button className="icon-btn" onClick={() => go("notifications")}><Icon name="bell"/><i/></button><div className="avatar">AP</div><div className="header-profile"><b>Amaya Perera</b><span>{role}</span></div></div></header>;
}

function Kpi({ label, value, note, icon, tone = "" }: { label: string; value: string; note: string; icon: IconName; tone?: string }) {
  return <Card className="kpi"><div className={`kpi-icon ${tone}`}><Icon name={icon}/></div><Text className="kpi-label">{label}</Text><div className="kpi-value-row"><Text className="kpi-value">{value}</Text><Badge tone={note.includes("+") || note.includes("available") ? "success" : note.includes("risk") ? "danger" : "neutral"}>{note}</Badge></div></Card>;
}

function PlannerDashboard({ go }: { go: (v: View) => void }) {
  return <><PageTitle title="Production Overview" subtitle="Tuesday, 10 June 2025 · Demo data" action={<><SelectField options={["This week", "Next 14 days", "This month"]}/><Button icon="spark" onClick={() => go("schedule")}>Generate Schedule</Button></>}/><div className="kpi-grid planner-kpis"><Kpi label="Active orders" value="24" note="+3 this week" icon="orders"/><Kpi label="Available machines" value="18/21" note="86% available" icon="machine" tone="teal"/><Kpi label="Scheduled operations" value="142" note="12 today" icon="calendar" tone="blue"/><Kpi label="Orders at risk" value="3" note="Needs review" icon="alert" tone="red"/><Kpi label="Machine utilisation" value="78.4%" note="+4.2%" icon="chart" tone="purple"/><Kpi label="Pending approvals" value="2" note="Awaiting manager" icon="clock" tone="amber"/></div><div className="dashboard-grid"><Card className="span-8"><CardHeader title="Production schedule preview" sub="Approved schedule · SCH-2025-018 v3" action={<button className="text-link" onClick={() => go("schedule")}>Open workspace →</button>}/><MiniTimeline/></Card><Card className="span-4"><CardHeader title="Machine availability" sub="18 of 21 resources available"/><div className="donut-wrap"><div className="donut"><span>86%<small>available</small></span></div><div className="legend-list"><span><i className="dot teal"/>Available <b>18</b></span><span><i className="dot amber"/>Maintenance <b>2</b></span><span><i className="dot red"/>Unavailable <b>1</b></span></div></div></Card><Card className="span-7"><CardHeader title="Production performance" sub="Planned vs completed operations"/><PerformanceChart/></Card><Card className="span-5"><CardHeader title="Alerts & exceptions" action={<Badge tone="danger">3 open</Badge>}/><div className="alert-list"><AlertRow tone="danger" title="ORD-001 may finish 6h late" meta="Painting capacity constraint · 8 min ago"/><AlertRow tone="warning" title="Cutting Machine M01 maintenance" meta="Scheduled today at 14:00"/><AlertRow tone="info" title="Schedule v4 ready for review" meta="Optimisation completed · 24 min ago"/></div></Card><Card className="span-4"><CardHeader title="Upcoming maintenance"/><MaintenanceRow machine="M01" task="Blade inspection" time="Today · 14:00"/><MaintenanceRow machine="M03" task="Filter replacement" time="12 Jun · 09:30"/></Card><Card className="span-4"><CardHeader title="Recent planning activity"/><Activity icon="check" title="Schedule v3 published" time="Manager · 38 min ago"/><Activity icon="upload" title="24 orders imported" time="Planner · 2 hours ago"/><Activity icon="wrench" title="M01 maintenance added" time="Admin · Yesterday"/></Card><Card className="span-4 quick-card"><CardHeader title="Quick actions"/><div className="quick-grid"><button onClick={() => go("orders")}><Icon name="plus"/><span>Add order</span></button><button onClick={() => go("import")}><Icon name="upload"/><span>Import data</span></button><button onClick={() => go("scenarios")}><Icon name="flask"/><span>New scenario</span></button><button onClick={() => go("reports")}><Icon name="chart"/><span>View reports</span></button></div></Card></div></>;
}

function CardHeader({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return <div className="card-header"><div><Text className="card-title">{title}</Text>{sub && <Text className="card-sub">{sub}</Text>}</div>{action}</div>;
}

function MiniTimeline() {
  return <div className="timeline"><div className="timeline-head"><span>Resource</span><span>08:00</span><span>10:00</span><span>12:00</span><span>14:00</span><span>16:00</span></div>{[
    ["Cutting M01", "ORD-001 · Cutting", "timeline-teal", "2 / 5"],
    ["Assembly A01", "ORD-002 · Assembly", "timeline-blue", "1 / 5"],
    ["Painting M03", "ORD-003 · Painting", "timeline-purple", "3 / 5"],
  ].map(([m, task, c, pos]) => <div className="timeline-row" key={m}><b>{m}</b><span className={`timeline-bar ${c}`} style={{ gridColumn: pos }}>{task}</span></div>)}</div>;
}

function PerformanceChart() {
  return <div className="chart-bars">{[["Mon", 62, 58], ["Tue", 78, 70], ["Wed", 68, 65], ["Thu", 88, 82], ["Fri", 82, 74], ["Sat", 58, 55], ["Sun", 72, 66]].map(([d, p, a]) => <div className="bar-group" key={d as string}><div><i style={{ height: `${p}%` }}/><i style={{ height: `${a}%` }}/></div><span>{d}</span></div>)}<div className="chart-legend"><span><i className="dot teal"/>Planned</span><span><i className="dot navy"/>Completed</span></div></div>;
}

function AlertRow({ tone, title, meta }: { tone: "danger" | "warning" | "info"; title: string; meta: string }) {
  return <div className="alert-row"><span className={`alert-icon ${tone}`}><Icon name={tone === "info" ? "spark" : "alert"}/></span><div><b>{title}</b><small>{meta}</small></div><Icon name="arrow" size={16}/></div>;
}
function MaintenanceRow({ machine, task, time }: { machine: string; task: string; time: string }) {
  return <div className="maintenance-row"><span><Icon name="wrench"/></span><div><b>{machine} · {task}</b><small>{time}</small></div><Badge tone="warning">Planned</Badge></div>;
}
function Activity({ icon, title, time }: { icon: IconName; title: string; time: string }) {
  return <div className="activity"><span><Icon name={icon}/></span><div><b>{title}</b><small>{time}</small></div></div>;
}

function ManagerDashboard({ go }: { go: (v: View) => void }) {
  return <><PageTitle title="Manager Decision Centre" subtitle="Approval, risk, and production performance overview" action={<Button icon="check" onClick={() => go("approvals")}>Review 3 Approvals</Button>}/><div className="kpi-grid manager-kpis"><Kpi label="Pending approvals" value="3" note="Needs review" icon="clock" tone="amber"/><Kpi label="Approved schedules" value="12" note="+2 this month" icon="check" tone="teal"/><Kpi label="Rejected schedules" value="2" note="This month" icon="close" tone="red"/><Kpi label="Orders at risk" value="3" note="Needs review" icon="alert" tone="red"/></div><div className="dashboard-grid"><Card className="span-8"><CardHeader title="Schedules awaiting your decision" sub="Review exact versions before publishing" action={<button className="text-link" onClick={() => go("approvals")}>View all →</button>}/><ApprovalTable compact/></Card><Card className="span-4"><CardHeader title="Target attainment" sub="Current production week"/><div className="score-ring"><div>91<small>%</small></div></div><div className="metric-lines"><span>Throughput <b>94%</b></span><span>Schedule adherence <b>89%</b></span><span>Quality target <b>96%</b></span></div></Card><Card className="span-7"><CardHeader title="Production performance"/><PerformanceChart/></Card><Card className="span-5"><CardHeader title="Active exceptions"/><div className="alert-list"><AlertRow tone="danger" title="M01 breakdown reported" meta="Supervisor · 12 minutes ago"/><AlertRow tone="warning" title="ORD-001 delivery risk" meta="Projected delay: 6 hours"/><AlertRow tone="info" title="Material replenishment due" meta="Oak panels · Tomorrow 08:00"/></div></Card></div></>;
}

function SupervisorDashboard({ go }: { go: (v: View) => void }) {
  return <><PageTitle title="Good morning, Amaya" subtitle="Tuesday, 10 June · Morning shift" action={<Button icon="alert" onClick={() => go("exceptions")}>Report Issue</Button>}/><Card className="supervisor-hero"><div><Badge tone="success">Approved & published</Badge><Text className="supervisor-title">Today's production schedule</Text><Text className="card-sub">SCH-2025-018 · Version 3 · Published at 07:42</Text></div><div className="shift-progress"><span><b>8</b> of 14 tasks complete</span><div><i/></div><small>57% shift progress</small></div><Button variant="secondary" onClick={() => go("supervisor-schedule")}>View Full Schedule <Icon name="arrow"/></Button></Card><div className="supervisor-grid"><Card><CardHeader title="Current task" action={<Badge tone="info">In progress</Badge>}/><Text className="task-order">ORD-001 · 100 Wooden Tables</Text><Text className="task-name">Cut table tops</Text><div className="task-detail-grid"><span><small>Machine</small><b>Cutting M01</b></span><span><small>Planned time</small><b>10:00 – 12:30</b></span><span><small>Completed</small><b>64 / 100 units</b></span></div><div className="progress"><i style={{ width: "64%" }}/></div><div className="task-actions"><Button variant="secondary">Pause Task</Button><Button icon="check">Mark Complete</Button></div></Card><Card><CardHeader title="Up next"/><TaskMini time="12:45" title="Assembly · ORD-002" machine="Station A01" status="Ready"/><TaskMini time="14:30" title="Sanding · ORD-001" machine="Station S02" status="Planned"/><TaskMini time="15:45" title="Painting · ORD-003" machine="Painting M03" status="Planned"/></Card></div><div className="mobile-bottom-nav"><button className="active" onClick={() => go("dashboard")}><Icon name="grid"/><span>Home</span></button><button onClick={() => go("supervisor-schedule")}><Icon name="calendar"/><span>Schedule</span></button><button onClick={() => go("exceptions")}><Icon name="alert"/><span>Report</span></button><button onClick={() => go("notifications")}><Icon name="bell"/><span>Alerts</span></button></div></>;
}

function TaskMini({ time, title, machine, status }: { time: string; title: string; machine: string; status: string }) {
  return <div className="task-mini"><span className="task-time">{time}</span><div><b>{title}</b><small>{machine}</small></div><Badge tone={status === "Ready" ? "success" : "neutral"}>{status}</Badge></div>;
}

function AdminDashboard({ go }: { go: (v: View) => void }) {
  return <><PageTitle title="Administration Overview" subtitle="User access, configuration, and system governance" action={<Button icon="plus" onClick={() => go("users")}>Add User</Button>}/><div className="kpi-grid manager-kpis"><Kpi label="Total users" value="48" note="+4 this month" icon="users"/><Kpi label="Active accounts" value="44" note="92% active" icon="check" tone="teal"/><Kpi label="Pending requests" value="5" note="Needs review" icon="clock" tone="amber"/><Kpi label="Factories" value="3" note="All operational" icon="factory" tone="blue"/></div><div className="dashboard-grid"><Card className="span-7"><CardHeader title="Pending access requests" action={<button className="text-link" onClick={() => go("users")}>Manage requests →</button>}/><SimpleTable headers={["User", "Organization", "Requested", "Status"]} rows={[["Nimal Silva", "Assembly Unit", "Today, 09:12", "Pending"], ["S. Fernando", "Moratuwa Factory", "Yesterday", "Pending"], ["Kasun Jay", "Planning Office", "08 Jun", "In review"]]}/></Card><Card className="span-5"><CardHeader title="Role distribution"/><div className="role-bars">{[["Production planners", 12, 70], ["Managers", 7, 42], ["Supervisors", 20, 92], ["Administrators", 4, 24]].map(([n, v, w]) => <div key={n as string}><span>{n}<b>{v}</b></span><i><em style={{ width: `${w}%` }}/></i></div>)}</div></Card><Card className="span-12"><CardHeader title="Recent system activity"/><SimpleTable headers={["Time", "Actor", "Action", "Entity", "Result"]} rows={[["10:32", "Amaya Perera", "Updated role", "user@nagarro.demo", "Success"], ["09:48", "System", "Published schedule", "SCH-2025-018 v3", "Success"], ["08:14", "Admin User", "Changed shift configuration", "Morning shift", "Success"]]}/></Card></div></>;
}

function OrdersPage({ go, notify }: { go: (v: View) => void; notify: (s: string) => void }) {
  const [add, setAdd] = useState(false);
  const [orders, setOrders] = useState(ordersSeed);
  const save = () => { setOrders([{ id: "ORD-006", product: "Conference Tables", qty: 30, due: "24 Jun 2025", priority: "Medium", status: "Pending" }, ...orders]); setAdd(false); notify("Production order ORD-006 created successfully."); };
  return <><PageTitle title="Production Orders" subtitle="Manage demand, priorities, and delivery commitments" action={<><Button variant="secondary" icon="upload" onClick={() => go("import")}>Import CSV / Excel</Button><Button icon="plus" onClick={() => setAdd(true)}>Add Order</Button></>}/><Card><div className="table-toolbar"><div className="search-box"><Icon name="search"/><input placeholder="Search orders or products…"/></div><SelectField options={["All statuses", "Pending", "Scheduled", "In production", "At risk"]}/><SelectField options={["All priorities", "High", "Medium", "Low"]}/><Button variant="ghost" icon="filter">10–20 Jun</Button></div><div className="table-scroll"><table><thead><tr><th><input type="checkbox"/></th><th>Order ID</th><th>Product</th><th>Quantity</th><th>Due date</th><th>Priority</th><th>Status</th><th/></tr></thead><tbody>{orders.map((o) => <tr key={o.id}><td><input type="checkbox"/></td><td><b>{o.id}</b></td><td>{o.product}</td><td>{o.qty} units</td><td>{o.due}</td><td><Badge tone={o.priority === "High" ? "danger" : o.priority === "Medium" ? "warning" : "neutral"}>{o.priority}</Badge></td><td><Badge tone={o.status === "At risk" ? "danger" : o.status === "In production" ? "info" : o.status === "Scheduled" ? "success" : "neutral"}>{o.status}</Badge></td><td><button className="more-btn">•••</button></td></tr>)}</tbody></table></div><div className="pagination"><span>Showing 1–{orders.length} of 24 orders</span><div><Button variant="ghost">Previous</Button><Button variant="secondary">1</Button><Button variant="ghost">2</Button><Button variant="ghost">3</Button><Button variant="ghost">Next</Button></div></div></Card>{add && <Modal title="Add Production Order" sub="Create demand for scheduling. Required fields are marked." close={() => setAdd(false)}><div className="modal-grid"><Field label="Order ID" value="ORD-006"/><Field label="Product" value="Conference Tables"/><Field label="Quantity" type="number" value="30"/><Field label="Due date" type="date" value="2025-06-24"/><SelectField label="Priority" options={["Medium", "High", "Low"]}/><SelectField label="Initial status" options={["Pending"]}/></div><div className="modal-footer"><Button variant="ghost" onClick={() => setAdd(false)}>Cancel</Button><Button icon="check" onClick={save}>Save Order</Button></div></Modal>}</>;
}

function Modal({ title, sub, children, close }: { title: string; sub?: string; children: ReactNode; close: () => void }) {
  return <div className="modal-backdrop"><div className="modal"><div className="modal-head"><div><Text className="modal-title">{title}</Text>{sub && <Text className="card-sub">{sub}</Text>}</div><button onClick={close}><Icon name="close"/></button></div>{children}</div></div>;
}

function ImportPage({ notify }: { notify: (s: string) => void }) {
  const [preview, setPreview] = useState(false);
  return <><PageTitle title="Planning Data Import" subtitle="Validate production data before adding it to the planning workspace" action={<Button variant="secondary" icon="download">Download Template</Button>}/><div className="import-layout"><Card><CardHeader title="1. Upload planning data" sub="CSV or Excel · Maximum 10 MB"/><button className="dropzone" onClick={() => setPreview(true)}><span><Icon name="upload" size={28}/></span><b>Drop a file here or click to browse</b><small>Orders, products, routings, and resource data supported</small></button>{preview && <div className="file-row"><span className="file-icon">XLS</span><div><b>June_Production_Orders.xlsx</b><small>28 KB · Upload complete</small></div><Badge tone="success">Ready</Badge></div>}</Card>{preview && <><Card><CardHeader title="2. Validation summary" sub="Review every issue before importing"/><div className="validation-kpis"><div><span className="valid"><Icon name="check"/></span><b>22</b><small>Valid records</small></div><div><span className="invalid"><Icon name="alert"/></span><b>2</b><small>Invalid records</small></div><div><span><Icon name="orders"/></span><b>24</b><small>Total rows</small></div></div></Card><Card className="import-errors"><CardHeader title="Validation errors" action={<Badge tone="danger">2 rows blocked</Badge>}/><SimpleTable headers={["Row", "Order ID", "Field", "Issue", "Required action"]} rows={[["8", "ORD-008", "Due date", "Date is before earliest start", "Choose a future date"], ["17", "ORD-017", "Product", "Product code not found", "Create or map product"]]}/><div className="import-footer"><Text className="card-sub">Invalid records will not be imported. Correct the source file and upload again, or import 22 valid rows only.</Text><Button onClick={() => notify("22 valid production records imported. 2 invalid rows were excluded.")} icon="check">Import 22 Valid Records</Button></div></Card></>}</div></>;
}

function ResourcesPage() {
  const [tab, setTab] = useState("Machines");
  const tabs = ["Machines", "Maintenance", "Workforce", "Shifts", "Materials"];
  return <><PageTitle title="Resource Management" subtitle="Monitor capacity, availability, and planned maintenance" action={<Button icon="plus">Add Resource</Button>}/><div className="tabs">{tabs.map((t) => <button className={tab === t ? "active" : ""} onClick={() => setTab(t)} key={t}>{t}</button>)}</div>{tab === "Machines" ? <><div className="resource-cards"><ResourceCard name="Cutting Machine M01" state="Maintenance due" util="82%" tone="warning"/><ResourceCard name="Assembly Station A01" state="Available" util="76%" tone="success"/><ResourceCard name="Painting Machine M03" state="In use" util="91%" tone="info"/><ResourceCard name="Sanding Station S02" state="Available" util="68%" tone="success"/></div><Card><CardHeader title="Machine directory" sub="Eligibility and current production status"/><SimpleTable headers={["Resource", "Type", "Eligible operations", "Shift", "Availability", "Utilisation"]} rows={[["Cutting M01", "CNC cutting", "Cutting, shaping", "Morning + Evening", "Maintenance 14:00", "82%"], ["Assembly A01", "Assembly", "Assembly, fitting", "Morning", "Available", "76%"], ["Painting M03", "Paint booth", "Painting, coating", "Morning + Evening", "In use", "91%"], ["Sanding S02", "Finishing", "Sanding, polishing", "Morning", "Available", "68%"]]}/></Card></> : <Card><CardHeader title={`${tab} overview`} sub={`Current ${tab.toLowerCase()} planning and availability`}/><SimpleTable headers={["Resource", "Schedule / level", "Owner", "Status"]} rows={tab === "Maintenance" ? [["Cutting M01", "10 Jun · 14:00", "Maintenance Team", "Planned"], ["Painting M03", "12 Jun · 09:30", "N. Silva", "Planned"], ["CNC M05", "Completed 09 Jun", "Maintenance Team", "Complete"]] : [["Morning shift", "06:00 – 14:00", "18 assigned", "Active"], ["Evening shift", "14:00 – 22:00", "14 assigned", "Planned"], ["Oak panel stock", "420 units", "Stores", "Available"]]}/></Card>}</>;
}

function ResourceCard({ name, state, util, tone }: { name: string; state: string; util: string; tone: "warning" | "success" | "info" }) {
  return <Card className="resource-card"><div className="resource-icon"><Icon name="machine"/></div><Badge tone={tone}>{state}</Badge><b>{name}</b><span>Current utilisation <strong>{util}</strong></span><div className="progress slim"><i style={{ width: util }}/></div></Card>;
}

function ProductsPage() {
  return <><PageTitle title="Products & Routings" subtitle="Define required manufacturing steps and eligible resources" action={<Button icon="plus">Add Product</Button>}/><div className="product-layout"><Card className="product-list"><CardHeader title="Products" sub="12 active products"/><div className="search-box"><Icon name="search"/><input placeholder="Search products…"/></div>{["Wooden Table", "Wooden Chair", "Oak Cabinet", "Office Desk", "Shelving Unit"].map((p, i) => <button className={i === 0 ? "active" : ""} key={p}><span className="product-thumb">{p.slice(0, 2).toUpperCase()}</span><div><b>{p}</b><small>PRD-{String(i + 1).padStart(3, "0")} · Active</small></div><Icon name="arrow" size={16}/></button>)}</Card><Card className="routing-card"><CardHeader title="Wooden Table routing" sub="PRD-001 · Revision 4 · Updated 06 June"/><div className="routing-scroll"><div className="routing-flow">{[["01", "Cutting", "Cutting M01 / CNC M05", "45 min"], ["02", "Assembly", "Assembly A01 / A02", "90 min"], ["03", "Sanding", "Sanding S02", "40 min"], ["04", "Painting", "Painting M03", "120 min"]].map(([n, op, m, t], i) => <div className="routing-step" key={op}><span className="routing-number">{n}</span><div className="routing-operation"><small>Operation</small><b>{op}</b></div><div className="routing-machine"><small>Eligible machine / workstation</small><b>{m}</b></div><div className="routing-duration"><small>Estimated processing duration</small><Badge tone="neutral">{t} / batch</Badge></div>{i < 3 && <i className="routing-connector"/>}</div>)}</div></div><div className="routing-note"><Icon name="alert"/><span>This routing defines required operation sequence and eligibility. Actual scheduled time slots are assigned during optimisation.</span></div><CardHeader title="Material requirements"/><SimpleTable headers={["Material", "Quantity / unit", "Current stock", "Status"]} rows={[["Oak timber panel", "1.8 m²", "420 m²", "Available"], ["Steel fasteners", "24 units", "8,400 units", "Available"], ["Wood primer", "0.4 L", "86 L", "Low soon"]]}/></Card></div></>;
}

function SchedulePage({ go, notify }: { go: (v: View) => void; notify: (s: string) => void }) {
  const [state, setState] = useState<"ready" | "running" | "complete">("complete");
  const generate = () => { setState("running"); setTimeout(() => setState("complete"), 1500); };
  return <><PageTitle title="Schedule Optimisation" subtitle="Generate a capacity-aware production schedule · Illustrative demo output" action={<><Button variant="secondary" icon="flask" onClick={() => go("scenarios")}>Create What-if Scenario</Button><Button icon="spark" onClick={generate} disabled={state === "running"}>{state === "running" ? "Optimising…" : "Generate Schedule"}</Button></>}/><Card className="schedule-config"><div><span className="step-tag">01</span><SelectField label="Planning horizon" options={["10–20 June 2025", "10–30 June 2025"]}/></div><div><span className="step-tag">02</span><SelectField label="Orders included" options={["24 eligible orders", "High priority only (5)"]}/></div><div><span className="step-tag">03</span><SelectField label="Optimisation objective" options={["Minimise late deliveries", "Maximise throughput", "Balance machine utilisation"]}/></div><div className="constraint-summary"><b>Active constraints</b><span>21 resources · 3 shifts · 2 maintenance windows · material availability</span></div></Card>{state === "running" ? <Card className="job-running"><span className="spinner"/><div><Text className="card-title">Optimisation run OPT-2025-046 is running</Text><Text className="card-sub">Evaluating machine capacity and due-date constraints. This simulated run takes a few seconds.</Text><div className="progress"><i style={{ width: "68%" }}/></div></div><Badge tone="info">Running</Badge></Card> : <><div className="schedule-summary"><Card><span><Icon name="check"/></span><div><small>Run status</small><b>Completed — Optimal</b></div></Card><Card><span><Icon name="calendar"/></span><div><small>Schedule version</small><b>SCH-2025-019 · v1</b></div></Card><Card><span><Icon name="clock"/></span><div><small>Expected makespan</small><b>9d 6h</b></div></Card><Card><span><Icon name="alert"/></span><div><small>Late orders</small><b>1 of 24</b></div></Card></div><Card className="gantt-card"><CardHeader title="Generated schedule timeline" sub="SCH-2025-019 v1 · Demo data · 10–20 June" action={<div className="gantt-actions"><Badge tone="success">Valid result</Badge><Button variant="ghost" icon="download">Export</Button></div>}/><Gantt/><div className="gantt-footer"><div><Text className="card-title">Ready for planner review</Text><Text className="card-sub">Only this exact version will be submitted. The current published schedule remains unchanged.</Text></div><Button icon="check" onClick={() => notify("SCH-2025-019 v1 submitted to the Production Manager for approval.")}>Submit for Approval</Button></div></Card><Card><CardHeader title="Optimisation run history"/><SimpleTable headers={["Run ID", "Started", "Objective", "Result", "Schedule"]} rows={[["OPT-2025-046", "Today, 10:32", "Minimise lateness", "Completed — Optimal", "SCH-2025-019 v1"], ["OPT-2025-045", "Today, 08:12", "Balance utilisation", "Completed — Feasible", "SCH-2025-018 v3"], ["OPT-2025-044", "Yesterday, 16:48", "Minimise makespan", "Infeasible", "No schedule created"], ["OPT-2025-043", "Yesterday, 14:06", "Maximise throughput", "Failed", "No confirmed result"]]}/></Card></>}</>;
}

function Gantt() {
  const rows = [
    ["Cutting M01", [["ORD-001 · Cutting", 2, 3, "g-teal"], ["ORD-004 · Cutting", 6, 2, "g-blue"]]],
    ["Assembly A01", [["ORD-002 · Assembly", 1, 3, "g-blue"], ["ORD-001 · Assembly", 5, 4, "g-teal"]]],
    ["Sanding S02", [["ORD-003 · Sanding", 3, 2, "g-purple"], ["ORD-001 · Sanding", 9, 2, "g-teal"]]],
    ["Painting M03", [["ORD-003 · Painting", 5, 3, "g-purple"], ["ORD-002 · Painting", 9, 3, "g-blue"]]],
  ] as [string, [string, number, number, string][]][];
  return <div className="gantt-scroll"><div className="gantt"><div className="gantt-head"><b>Machine / Station</b>{["Tue 10", "Wed 11", "Thu 12", "Fri 13", "Mon 16", "Tue 17", "Wed 18", "Thu 19", "Fri 20"].map((d) => <span key={d}>{d}</span>)}</div>{rows.map(([name, bars]) => <div className="gantt-row" key={name}><b>{name}</b>{bars.map(([label, start, width, color]) => <span className={`gantt-bar ${color}`} style={{ gridColumn: `${start + 1} / span ${width}` }} key={label}>{label}</span>)}</div>)}</div></div>;
}

function ScenariosPage({ notify }: { notify: (s: string) => void }) {
  const [ran, setRan] = useState(true);
  return <><PageTitle title="What-if Scenario Workspace" subtitle="Explore hypothetical changes without modifying the approved schedule" action={<Button icon="plus">Create Scenario</Button>}/><div className="scenario-banner"><Icon name="flask"/><div><b>Safe simulation workspace</b><span>Scenario changes do not modify the current approved schedule.</span></div></div><div className="scenario-grid"><Card><CardHeader title="Scenario A — M01 downtime" sub="Based on SCH-2025-018 v3"/><div className="form-stack"><Field label="Scenario name" value="M01 downtime + urgent order"/><SelectField label="Baseline schedule" options={["SCH-2025-018 v3 · Published", "SCH-2025-017 v2 · Archived"]}/><div className="change-block"><div><Badge tone="danger">Machine downtime</Badge><button>Remove</button></div><b>Cutting Machine M01</b><span>10 June, 14:00 → 11 June, 10:00</span></div><div className="change-block"><div><Badge tone="warning">Urgent order</Badge><button>Remove</button></div><b>ORD-025 · 20 Conference Tables</b><span>Priority: Urgent · Due 16 June</span></div><Button variant="secondary" icon="plus">Add hypothetical change</Button><Button icon="spark" onClick={() => setRan(true)}>Run Scenario</Button></div></Card>{ran && <Card className="comparison"><CardHeader title="Baseline vs Scenario A" sub="Completed — Feasible · Demo data" action={<Badge tone="success">Valid proposal</Badge>}/><div className="comparison-grid"><CompareMetric label="Expected completion" base="20 Jun · 16:00" scenario="21 Jun · 12:00" delta="+20 hours" bad/><CompareMetric label="Late orders" base="1" scenario="3" delta="+2 orders" bad/><CompareMetric label="Machine utilisation" base="78.4%" scenario="81.2%" delta="+2.8%" /><CompareMetric label="Throughput" base="94%" scenario="88%" delta="-6%" bad/></div><div className="compare-chart"><div className="compare-head"><span>Baseline schedule</span><span>Scenario A</span></div>{["ORD-001", "ORD-002", "ORD-003", "ORD-025"].map((o, i) => <div key={o}><b>{o}</b><span><i style={{ width: `${55 + i * 8}%` }}/></span><span><i className="scenario-bar" style={{ width: `${65 + i * 7}%` }}/></span></div>)}</div><div className="gantt-footer"><Text className="card-sub">Selecting this result creates a proposal only. A manager must approve before publication.</Text><Button icon="check" onClick={() => notify("Scenario A selected as a proposal. The approved schedule was not changed.")}>Select as Proposal</Button></div></Card>}</div></>;
}

function CompareMetric({ label, base, scenario, delta, bad }: { label: string; base: string; scenario: string; delta: string; bad?: boolean }) {
  return <div className="compare-metric"><span>{label}</span><div><small>Baseline</small><b>{base}</b></div><Icon name="arrow"/><div><small>Scenario</small><b>{scenario}</b></div><Badge tone={bad ? "danger" : "success"}>{delta}</Badge></div>;
}

function ApprovalsPage({ role, notify }: { role: Role; notify: (s: string) => void }) {
  const [review, setReview] = useState(false);
  const [reject, setReject] = useState(false);
  return <><PageTitle title={role === "Manager" ? "Pending Schedule Approvals" : "Schedule Approvals"} subtitle={role === "Manager" ? "Review submitted versions and publish approved production plans" : "Track schedules submitted for manager review"}/><div className="approval-layout"><Card><CardHeader title={role === "Manager" ? "Awaiting your decision" : "Approval history"} sub="3 schedules · sorted by submission time"/><ApprovalTable onReview={() => setReview(true)} canReview={role === "Manager"}/></Card><Card className="approval-detail"><CardHeader title="SCH-2025-019 · Version 1" sub="Submitted by D. Fernando · Today, 10:44" action={<Badge tone="warning">Pending approval</Badge>}/><div className="approval-kpis"><span><small>Result</small><b>Optimal</b></span><span><small>Late orders</small><b>1 / 24</b></span><span><small>Utilisation</small><b>81.2%</b></span><span><small>Makespan</small><b>9d 6h</b></span></div><MiniTimeline/><div className="comments"><b>Planner comments</b><p>Prioritized ORD-001 delivery while respecting M01 maintenance. Scenario A was reviewed but not selected due to increased late orders.</p></div>{role === "Manager" ? <div className="approval-actions"><Button variant="danger" onClick={() => setReject(true)}>Reject Schedule</Button><Button icon="check" onClick={() => setReview(true)}>Approve Version 1</Button></div> : <div className="permission-note"><Icon name="alert"/><span>Only Production Managers can approve or reject submitted schedules.</span></div>}</Card></div>{review && <Modal title="Approve and publish schedule?" sub="You are approving SCH-2025-019 · Version 1. This exact version will become the published production schedule." close={() => setReview(false)}><div className="confirmation-box"><Icon name="check"/><div><b>SCH-2025-019 · Version 1</b><span>Submitted today at 10:44 · Result: Optimal</span></div></div><div className="modal-footer"><Button variant="ghost" onClick={() => setReview(false)}>Cancel</Button><Button icon="check" onClick={() => { setReview(false); notify("SCH-2025-019 v1 approved and published successfully."); }}>Approve & Publish</Button></div></Modal>}{reject && <Modal title="Reject schedule" sub="A reason is required so the planner can revise the proposal." close={() => setReject(false)}><label className="field"><span className="field-label">Rejection reason</span><textarea placeholder="Explain the constraints or changes required…"/></label><div className="modal-footer"><Button variant="ghost" onClick={() => setReject(false)}>Cancel</Button><Button variant="danger" onClick={() => { setReject(false); notify("Schedule rejected. The planner has been notified."); }}>Confirm Rejection</Button></div></Modal>}</>;
}

function ApprovalTable({ compact, onReview, canReview }: { compact?: boolean; onReview?: () => void; canReview?: boolean }) {
  return <div className="table-scroll"><table><thead><tr><th>Schedule</th><th>Version</th><th>Submitted by</th>{!compact && <th>Submitted</th>}<th>Status</th><th/></tr></thead><tbody>{[["SCH-2025-019", "v1", "D. Fernando", "Today, 10:44"], ["SCH-2025-020", "v2", "K. Silva", "Today, 09:20"], ["SCH-2025-021", "v1", "D. Fernando", "Yesterday"]].map((r) => <tr key={r[0]}><td><b>{r[0]}</b></td><td>{r[1]}</td><td>{r[2]}</td>{!compact && <td>{r[3]}</td>}<td><Badge tone="warning">Pending</Badge></td><td><button className="text-link" onClick={onReview}>{canReview ? "Review" : "View"}</button></td></tr>)}</tbody></table></div>;
}

function SupervisorSchedule({ go }: { go: (v: View) => void }) {
  return <><PageTitle title="Approved Schedule" subtitle="SCH-2025-019 · Version 1 · Approved & published" action={<SelectField options={["Tuesday, 10 June", "Wednesday, 11 June"]}/>}/><div className="schedule-date-strip">{["09 Mon", "10 Tue", "11 Wed", "12 Thu", "13 Fri"].map((d, i) => <button className={i === 1 ? "active" : ""} key={d}><small>{d.split(" ")[0]}</small><b>{d.split(" ")[1]}</b></button>)}</div><div className="mobile-task-list"><TaskCard status="Complete" order="ORD-003" task="Prepare cabinet panels" time="06:30 – 08:00" machine="Cutting M01"/><TaskCard status="In progress" order="ORD-001" task="Cut table tops" time="10:00 – 12:30" machine="Cutting M01"/><TaskCard status="Ready" order="ORD-002" task="Chair frame assembly" time="12:45 – 14:15" machine="Assembly A01"/><TaskCard status="Planned" order="ORD-001" task="Table sanding" time="14:30 – 15:30" machine="Sanding S02"/></div><Card className="schedule-safety"><Icon name="alert"/><div><b>Need to report a delay or breakdown?</b><span>Your report notifies the planning team. It does not replace this published schedule.</span></div><Button variant="secondary" onClick={() => go("exceptions")}>Report Issue</Button></Card></>;
}

function TaskCard({ status, order, task, time, machine }: { status: string; order: string; task: string; time: string; machine: string }) {
  return <Card className={`mobile-task ${status === "In progress" ? "current" : ""}`}><div className="task-card-head"><Badge tone={status === "Complete" ? "success" : status === "In progress" ? "info" : status === "Ready" ? "warning" : "neutral"}>{status}</Badge><span>{order}</span></div><Text className="task-name">{task}</Text><div className="task-meta"><span><Icon name="clock"/>{time}</span><span><Icon name="machine"/>{machine}</span></div></Card>;
}

function ExceptionsPage({ notify }: { notify: (s: string) => void }) {
  const [tab, setTab] = useState("Report issue");
  return <><PageTitle title="Execution Exceptions" subtitle="Report production issues for planner review"/><div className="tabs"><button className={tab === "Report issue" ? "active" : ""} onClick={() => setTab("Report issue")}>Report issue</button><button className={tab === "History" ? "active" : ""} onClick={() => setTab("History")}>Exception history</button></div>{tab === "Report issue" ? <Card className="exception-form"><div className="form-grid"><SelectField label="Affected task" options={["ORD-001 · Cutting · 10:00–12:30", "ORD-002 · Assembly · 12:45–14:15"]}/><SelectField label="Machine / station" options={["Cutting Machine M01", "Assembly Station A01"]}/><SelectField label="Exception type" options={["Machine breakdown", "Production delay", "Material shortage", "Other"]}/><Field label="Reported time" type="datetime-local" value="2025-06-10T11:18"/></div><label className="field"><span className="field-label">Description</span><textarea placeholder="Describe what happened and any immediate action taken…"/></label><div className="scenario-banner"><Icon name="alert"/><div><b>This report does not change the published schedule</b><span>The planner will review the exception and initiate replanning if necessary.</span></div></div><Button className="btn-block" icon="send" onClick={() => notify("Exception EXC-042 submitted. The planning team has been notified.")}>Submit Exception</Button></Card> : <Card><SimpleTable headers={["Reference", "Reported", "Type", "Affected resource", "Status"]} rows={[["EXC-041", "Today, 08:22", "Material shortage", "Assembly A01", "In progress"], ["EXC-039", "Yesterday", "Production delay", "Painting M03", "Resolved"], ["EXC-038", "08 Jun", "Machine breakdown", "Cutting M01", "Resolved"]]}/></Card>}</>;
}

function UsersPage({ notify }: { notify: (s: string) => void }) {
  const [add, setAdd] = useState(false);
  return <><PageTitle title="User Management" subtitle="Manage access, roles, and account status" action={<Button icon="plus" onClick={() => setAdd(true)}>Add User</Button>}/><Card><div className="table-toolbar"><div className="search-box"><Icon name="search"/><input placeholder="Search users…"/></div><SelectField options={["All roles", "Planner", "Manager", "Supervisor", "Administrator"]}/><SelectField options={["All statuses", "Active", "Pending", "Deactivated"]}/></div><SimpleTable headers={["User", "Email", "Role", "Factory", "Status", "Last active"]} rows={[["Amaya Perera", "amaya@demo.lk", "Production Planner", "Moratuwa", "Active"], ["Nimal Silva", "nimal@demo.lk", "Supervisor", "Moratuwa", "Active"], ["Sara Fernando", "sara@demo.lk", "Production Manager", "Colombo", "Active"], ["Kasun Jay", "kasun@demo.lk", "Pending assignment", "Moratuwa", "Pending"]]}/></Card>{add && <Modal title="Add user" sub="New users receive an invitation. Privileged roles should follow your approval policy." close={() => setAdd(false)}><div className="modal-grid"><Field label="Full name" placeholder="Enter full name"/><Field label="Work email" placeholder="name@company.com"/><SelectField label="Role" options={["Production Supervisor", "Production Planner", "Production Manager", "Administrator"]}/><SelectField label="Factory" options={["Moratuwa Demo Factory", "Colombo Factory"]}/></div><div className="modal-footer"><Button variant="ghost" onClick={() => setAdd(false)}>Cancel</Button><Button onClick={() => { setAdd(false); notify("User invitation sent successfully."); }}>Send Invitation</Button></div></Modal>}</>;
}

function ReportsPage() {
  return <><PageTitle title="Reports & KPIs" subtitle="Production performance and planning effectiveness" action={<Button variant="secondary" icon="download">Export Report</Button>}/><div className="kpi-grid manager-kpis"><Kpi label="Schedule adherence" value="89.2%" note="+3.1%" icon="check" tone="teal"/><Kpi label="Overall utilisation" value="78.4%" note="+4.2%" icon="chart" tone="blue"/><Kpi label="On-time delivery" value="92.1%" note="+1.8%" icon="clock" tone="purple"/><Kpi label="Weekly throughput" value="486" note="+24 units" icon="orders" tone="amber"/></div><div className="dashboard-grid"><Card className="span-8"><CardHeader title="Throughput and completion trend" sub="Last 7 production days"/><PerformanceChart/></Card><Card className="span-4"><CardHeader title="Order status mix"/><div className="donut-wrap"><div className="donut report-donut"><span>24<small>orders</small></span></div><div className="legend-list"><span><i className="dot teal"/>On track <b>18</b></span><span><i className="dot amber"/>At risk <b>3</b></span><span><i className="dot red"/>Late <b>1</b></span><span><i className="dot navy"/>Pending <b>2</b></span></div></div></Card></div></>;
}

function GenericPage({ view }: { view: View }) {
  const data: Partial<Record<View, [string, string]>> = { notifications: ["Notifications", "Planning updates, exceptions, and approval activity"], settings: ["Profile & Settings", "Manage your profile, preferences, and workspace"], audit: ["Audit Log", "Trace role, schedule, and configuration changes"] };
  const [title, sub] = data[view] || ["Workspace", "DevPlanner"];
  return <><PageTitle title={title} subtitle={sub}/><Card>{view === "notifications" ? <div className="alert-list wide"><AlertRow tone="danger" title="Breakdown reported on Cutting Machine M01" meta="EXC-042 · Supervisor · Just now"/><AlertRow tone="info" title="Schedule SCH-2025-019 v1 submitted" meta="Awaiting Production Manager approval · 12 min ago"/><AlertRow tone="warning" title="ORD-001 is projected to finish 6 hours late" meta="Constraint: painting capacity · 32 min ago"/></div> : view === "audit" ? <SimpleTable headers={["Timestamp", "Actor", "Action", "Object", "Outcome"]} rows={[["10 Jun · 10:44", "D. Fernando", "Submitted schedule", "SCH-2025-019 v1", "Success"], ["10 Jun · 09:22", "Admin", "Changed user role", "N. Silva", "Success"], ["09 Jun · 16:08", "S. Fernando", "Rejected schedule", "SCH-2025-017 v1", "Reason recorded"]]}/> : <div className="settings-grid"><div><Text className="card-title">Personal details</Text><Field label="Full name" value="Amaya Perera"/><Field label="Work email" value="planner@devplanner.demo"/><Button>Save Changes</Button></div><div><Text className="card-title">Workspace preferences</Text><SelectField label="Default factory" options={["Moratuwa Demo Factory"]}/><SelectField label="Time zone" options={["Asia/Colombo (UTC+05:30)"]}/><SelectField label="Date format" options={["DD MMM YYYY"]}/></div></div>}</Card></>;
}

function SimpleTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return <div className="table-scroll"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{j === 0 ? <b>{c}</b> : c === "Active" || c === "Success" || c === "Complete" || c === "Available" ? <Badge tone="success">{c}</Badge> : c === "Pending" || c === "Planned" || c === "In review" || c === "Low soon" ? <Badge tone="warning">{c}</Badge> : c === "Infeasible" || c === "Failed" ? <Badge tone="danger">{c}</Badge> : c}</td>)}</tr>)}</tbody></table></div>;
}

function Assistant({ open, close }: { open: boolean; close: () => void }) {
  const [messages, setMessages] = useState<{ from: "ai" | "user"; text: string }[]>([{ from: "ai", text: "Hello, Amaya. I can explain the demo schedule, resource availability, and production risks. I cannot change approved schedules or permissions." }]);
  const [input, setInput] = useState("");
  const send = (text = input) => { if (!text.trim()) return; setMessages((m) => [...m, { from: "user", text }, { from: "ai", text: text.includes("ORD-001") ? "ORD-001 is projected 6 hours late because Painting Machine M03 is at 91% utilisation and M01 has maintenance today at 14:00. Consider reviewing Scenario A before replanning." : "Based on the fictional demo data, 18 of 21 machines are available today. M01 has planned maintenance, M03 is in use, and one resource is unavailable." }]); setInput(""); };
  return <div className={`assistant ${open ? "open" : ""}`}><div className="assistant-head"><div><span><Icon name="spark"/></span><div><b>DevPlanner AI</b><small>Demo assistant · Fictional data</small></div></div><div><button onClick={() => setMessages([])}>Clear</button><button onClick={close}><Icon name="close"/></button></div></div><div className="assistant-body">{messages.length === 0 ? <div className="empty-chat"><Icon name="spark" size={28}/><b>Start a new conversation</b><span>Ask about orders, schedules, or machine availability.</span></div> : messages.map((m, i) => <div className={`message ${m.from}`} key={i}>{m.from === "ai" && <span><Icon name="spark"/></span>}<p>{m.text}</p></div>)}<div className="suggestions"><span>Suggested questions</span>{["Why is Order ORD-001 delayed?", "Which machines are unavailable today?", "Compare the current schedule with Scenario A."].map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div></div><div className="assistant-foot"><div><input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Ask about production planning…"/><button onClick={() => send()}><Icon name="send"/></button></div><small>Prototype only. A production assistant requires a secured backend and permission checks.</small></div></div>;
}

function AppView({ role, view, go, notify }: { role: Role; view: View; go: (v: View) => void; notify: (s: string) => void }) {
  if (view === "dashboard") return role === "Planner" ? <PlannerDashboard go={go}/> : role === "Manager" ? <ManagerDashboard go={go}/> : role === "Supervisor" ? <SupervisorDashboard go={go}/> : <AdminDashboard go={go}/>;
  if (view === "orders") return <OrdersPage go={go} notify={notify}/>;
  if (view === "import") return <ImportPage notify={notify}/>;
  if (view === "resources") return <ResourcesPage/>;
  if (view === "products") return <ProductsPage/>;
  if (view === "schedule") return <SchedulePage go={go} notify={notify}/>;
  if (view === "scenarios") return <ScenariosPage notify={notify}/>;
  if (view === "approvals") return <ApprovalsPage role={role} notify={notify}/>;
  if (view === "supervisor-schedule") return <SupervisorSchedule go={go}/>;
  if (view === "exceptions") return <ExceptionsPage notify={notify}/>;
  if (view === "users") return <UsersPage notify={notify}/>;
  if (view === "reports") return <ReportsPage/>;
  return <GenericPage view={view}/>;
}

export default function App() {
  const [view, setView] = useState<View>("login");
  const [authenticated, setAuthenticated] = useState(false);
  const [role, setRole] = useState<Role>("Planner");
  const [sidebar, setSidebar] = useState(false);
  const [ai, setAi] = useState(false);
  const [toast, setToast] = useState("");
  const notify = (message: string) => { setToast(message); setTimeout(() => setToast(""), 3500); };
  const authView = useMemo(() => {
    if (view === "register") return <Register go={setView}/>;
    if (view === "register-success") return <AuthSuccess type="register" go={setView}/>;
    if (view === "forgot") return <Forgot go={setView}/>;
    if (view === "forgot-success") return <AuthSuccess type="forgot" go={setView}/>;
    return <Login go={setView} signIn={(email) => { setRole(roleFromEmail(email)); setAuthenticated(true); setView("dashboard"); }}/>;
  }, [view]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: "smooth" }); }, [view]);
  if (!authenticated) return authView;
  return <div className="app-shell"><Sidebar role={role} setRole={setRole} view={view} go={setView} open={sidebar} close={() => setSidebar(false)} logout={() => { setAuthenticated(false); setView("login"); }} openAI={() => setAi(true)}/><div className="app-main"><Header toggle={() => setSidebar(true)} role={role} go={setView} openAI={() => setAi(true)}/><main className="content"><AppView role={role} view={view} go={setView} notify={notify}/></main></div><button className="floating-ai" onClick={() => setAi(true)} aria-label="Open AI Assistant"><Icon name="spark" size={22}/></button><Assistant open={ai} close={() => setAi(false)}/>{toast && <div className="toast"><span><Icon name="check"/></span><div><b>Action completed</b><small>{toast}</small></div><button onClick={() => setToast("")}><Icon name="close"/></button></div>}</div>;
}

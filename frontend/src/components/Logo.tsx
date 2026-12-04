import { Icon } from "./Icon";

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`logo ${dark ? "logo-dark" : ""}`}>
      <span className="logo-mark"><Icon name="factory" size={20} /></span>
      <span><b>DevPlanner</b><small>Smart production planning</small></span>
    </div>
  );
}

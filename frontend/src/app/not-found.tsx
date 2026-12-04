import Link from "next/link";

export default function NotFound() {
  return (
    <div className="full-center">
      <div className="state-box">
        <b>Page not found</b>
        <span>The page you are looking for does not exist.</span>
        <Link className="btn btn-primary" href="/">Go to dashboard</Link>
      </div>
    </div>
  );
}

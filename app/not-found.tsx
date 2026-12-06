import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page">
      <header className="topbar">
        <div className="brand">ThyroCare</div>
      </header>
      <h1 className="page-title">This page isn&apos;t here</h1>
      <p className="page-sub">The link may be old, or the record may no longer be shared with you.</p>
      <div className="wrap wrap--read">
        <Link className="btn btn--primary" href="/">
          Back to start
        </Link>
      </div>
    </main>
  );
}

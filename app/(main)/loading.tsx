export default function Loading() {
  return (
    <main className="page" aria-busy="true" aria-label="Loading your record">
      <header className="topbar">
        <div className="brand">ThyroCare</div>
      </header>
      <div className="skeleton skeleton-title" />
      <div className="wrap">
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
      </div>
    </main>
  );
}

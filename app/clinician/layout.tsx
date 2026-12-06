export default function ClinicianLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <div className="shell-main">{children}</div>
    </div>
  );
}

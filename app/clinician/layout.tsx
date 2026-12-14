export default function ClinicianLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell shell--staff">
      <div className="shell-main">{children}</div>
    </div>
  );
}

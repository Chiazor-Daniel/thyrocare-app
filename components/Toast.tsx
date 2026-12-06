export default function Toast({ msg }: { msg?: string | string[] }) {
  const text = Array.isArray(msg) ? msg[0] : msg;
  if (!text) return null;
  return (
    <div className="toast" role="status">
      {text}
    </div>
  );
}

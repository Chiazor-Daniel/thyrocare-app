import Icon, { type IconName } from "@/components/Icon";

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  icon: IconName;
  /** Read by screen readers and shown as the hover tooltip. */
  label: string;
  tone?: "plain" | "accent";
};

/** The one look for small utility actions: an icon with a tooltip, never a loose text link. */
export default function IconButton({ icon, label, tone = "plain", className = "", type = "button", ...rest }: Props) {
  return (
    <button type={type} className={`icon-btn${tone === "accent" ? " icon-btn--accent" : ""} ${className}`.trim()} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

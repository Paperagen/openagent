import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { cn } from "cn";

type CalloutTone = "info" | "build" | "plan" | "warning";

const TONE_MAP: Record<
  CalloutTone,
  {
    container: string;
    iconColor: string;
    Icon: typeof Info;
  }
> = {
  info: {
    container: "border-link/35 bg-[var(--surface-badge-tint)] text-foreground",
    iconColor: "text-link",
    Icon: Info,
  },
  build: {
    container: "border-mode-build/30 bg-mode-build/[0.07] text-foreground",
    iconColor: "text-mode-build",
    Icon: CheckCircle2,
  },
  plan: {
    container: "border-mode-plan/30 bg-mode-plan/[0.07] text-foreground",
    iconColor: "text-mode-plan",
    Icon: AlertTriangle,
  },
  warning: {
    container: "border-mode-error/35 bg-mode-error/[0.08] text-foreground",
    iconColor: "text-mode-error",
    Icon: ShieldAlert,
  },
};

interface CalloutProps {
  tone?: CalloutTone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}

export function Callout({
  tone = "info",
  title,
  children,
  className,
}: CalloutProps) {
  const { container, iconColor, Icon } = TONE_MAP[tone];

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed",
        container,
        className
      )}
    >
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", iconColor)}
        aria-hidden="true"
      />
      <div className="min-w-0 space-y-1">
        {title ? <p className="font-semibold text-foreground">{title}</p> : null}
        <div className="text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

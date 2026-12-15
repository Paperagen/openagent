import { cn } from "cn";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("size-5 shrink-0", className)}
    >
      <rect
        x="2.5"
        y="3.5"
        width="19"
        height="17"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M7.5 9.25L10.75 12L7.5 14.75"
        stroke="var(--link)"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.5 14.75H16.5"
        stroke="var(--mode-build)"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

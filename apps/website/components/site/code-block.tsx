import { cn } from "cn";
import { CopyButton } from "@/components/site/copy-button";

interface CodeBlockProps {
  code: string;
  language?: "bash" | "powershell" | "cmd" | "toml" | "text" | "json";
  title?: string;
  className?: string;
}

export function CodeBlock({
  code,
  language = "bash",
  title,
  className,
}: CodeBlockProps) {
  const trimmed = code.trimEnd();

  return (
    <div
      className={cn(
        "terminal-dark min-w-0 overflow-hidden rounded-xl border border-border bg-[#0d0d0d]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border bg-[#121212] px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-xs font-medium text-link">
            {language}
          </span>
          {title ? (
            <span className="truncate font-mono text-xs text-muted-foreground">
              {title}
            </span>
          ) : null}
        </div>
        <CopyButton value={trimmed} label={`Copy ${language} snippet`} />
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[13px] leading-relaxed text-[#f4f4f6] sm:text-sm">
        <code>{trimmed}</code>
      </pre>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowRight } from "lucide-react";
import { CodeBlock } from "@/components/site/code-block";
import { TROUBLESHOOTING_ITEMS } from "@/lib/site-data";

export const metadata: Metadata = {
  title: "Troubleshooting",
  description:
    "Fix common OpenAgent issues including missing API keys, 503 model overload, Free Tier limits, 30s timeouts, terminal colors, and RTL text.",
};

export default function TroubleshootingPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      <header className="border-b border-border pb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Fix common problems
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Each item shows the error, the cause, and the fix.
        </p>

        <nav
          aria-label="Common issues"
          className="mt-6 flex flex-wrap gap-2"
        >
          {TROUBLESHOOTING_ITEMS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
            >
              {item.error}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-10 space-y-6">
        {TROUBLESHOOTING_ITEMS.map((item) => (
          <section
            key={item.id}
            id={item.id}
            className="scroll-mt-24 rounded-xl border border-border bg-card p-5 sm:p-6"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 size-5 shrink-0 text-mode-plan"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 space-y-3">
                <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                  {item.error}
                </h2>

                <dl className="space-y-2 text-sm leading-relaxed">
                  <div>
                    <dt className="inline font-semibold text-foreground">
                      Cause:{" "}
                    </dt>
                    <dd className="inline text-muted-foreground">
                      {item.cause}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-foreground">
                      Fix:{" "}
                    </dt>
                    <dd className="inline text-muted-foreground">{item.fix}</dd>
                  </div>
                </dl>

                {item.command ? (
                  <CodeBlock
                    code={item.command}
                    language={item.shell ?? "bash"}
                    className="mt-3"
                  />
                ) : null}
              </div>
            </div>
          </section>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5 sm:p-6">
        <p className="text-sm text-muted-foreground">
          Need all environment variables or CLI flags?
        </p>
        <div className="flex flex-wrap gap-4">
          <Link
            href="/reference#env-vars"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <span>Environment variables</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <Link
            href="/docs#providers"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <span>Provider setup</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}

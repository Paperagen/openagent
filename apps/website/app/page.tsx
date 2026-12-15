import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { CodeBlock } from "@/components/site/code-block";
import { HeroStage } from "@/components/site/hero-stage";
import { CodingLoopStage } from "@/components/site/coding-loop-stage";
import { MemoryInspector } from "@/components/site/memory-inspector";
import { SafetyShadowSection } from "@/components/site/safety-shadow-section";
import { ProviderShowcase } from "@/components/site/provider-showcase";
import { TerminalThemePreview } from "@/components/site/terminal-theme-preview";
import { cn } from "cn";

export default function HomePage() {
  return (
    <div className="flex flex-col">
      {/* 2.1 Hero — Dark Architectural Drafting + Parallax Depth + Telemetry */}
      <HeroStage />

      {/* 2.2 What It Does — Light Drafting Paper + Sticky Capability Rail */}
      <CodingLoopStage />

      {/* 2.3 Persistent Memory — Dark Polar Night Interactive Inspector */}
      <MemoryInspector />

      {/* 2.4 Safety & Control — Light Drafting Paper + Shadow-Git Track + Mode Panel */}
      <SafetyShadowSection />

      {/* 2.5 Providers — Dark Interactive Provider & Transport Matrix */}
      <ProviderShowcase />

      {/* 2.6 Terminal Experience — Dark Instrument Theme & Fallback Switcher */}
      <TerminalThemePreview />

      {/* 2.7 Get Started Strip */}
      <section className="bg-background">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="flex flex-col justify-between gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                Ready in one command.
              </h2>
              <p className="text-sm text-muted-foreground">
                Requires Node.js 22+ and git, or download the standalone binary.
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
              <CodeBlock
                code="npx @anirudhmkdev/openagent"
                language="bash"
                className="sm:min-w-80"
              />
              <Link
                href="/install"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "min-h-11 shrink-0 gap-2 px-5 font-semibold"
                )}
              >
                <span>Full install guide</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

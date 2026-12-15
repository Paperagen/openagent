"use client";

import { useRef } from "react";
import Link from "next/link";
import {
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CodeBlock } from "@/components/site/code-block";
import { HeroVideo } from "@/components/site/hero-video";
import { SITE_LINKS } from "@/lib/site-data";
import { cn } from "cn";

const EASE_INSTRUMENT = [0.16, 1, 0.3, 1] as const;

const TELEMETRY_NODES = [
  { left: "54%", top: "14%", delay: 0, duration: 2.8, tone: "bg-primary" },
  { left: "86%", top: "18%", delay: 0.9, duration: 3.2, tone: "bg-mode-build" },
  { left: "94%", top: "48%", delay: 0.4, duration: 2.6, tone: "bg-primary" },
  { left: "52%", top: "86%", delay: 1.3, duration: 3.0, tone: "bg-mode-plan" },
  { left: "78%", top: "88%", delay: 0.6, duration: 2.9, tone: "bg-primary" },
  { left: "92%", top: "80%", delay: 1.6, duration: 3.4, tone: "bg-mode-build" },
] as const;

export function HeroStage() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { amount: 0.1 });
  const shouldReduceMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });

  const videoScale = useTransform(scrollYProgress, [0, 1], [1, 0.97]);
  const videoY = useTransform(scrollYProgress, [0, 1], [0, 22]);

  return (
    <section
      ref={sectionRef}
      className="bg-drafting-dark relative overflow-x-clip border-b border-border"
    >
      {/* Calibrated architectural telemetry nodes (compositor-only opacity/scale, pauses offscreen & reduced-motion) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 mx-auto hidden max-w-6xl lg:block"
      >
        {TELEMETRY_NODES.map((node, idx) => (
          <motion.span
            key={idx}
            style={{ left: node.left, top: node.top }}
            animate={
              !shouldReduceMotion && inView
                ? { opacity: [0.15, 0.85, 0.15], scale: [0.85, 1.15, 0.85] }
                : { opacity: 0.3, scale: 1 }
            }
            transition={
              !shouldReduceMotion && inView
                ? {
                    duration: node.duration,
                    delay: node.delay,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }
                : { duration: 0.2 }
            }
            className={cn(
              "absolute size-1.5 rounded-[1px]",
              node.tone
            )}
          />
        ))}
      </div>

      <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[1.02fr_1.18fr] lg:items-center lg:gap-12 lg:px-8">
        <div className="min-w-0 space-y-6">
          <motion.div
            initial={shouldReduceMotion ? false : { y: 10 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.45, ease: EASE_INSTRUMENT }}
            className="flex flex-wrap items-center gap-2"
          >
            <Badge
              variant="outline"
              className="border-primary/40 bg-primary/10 font-mono text-[11px] text-primary"
            >
              Open source · MIT
            </Badge>
            <Badge
              variant="outline"
              className="border-border bg-card font-mono text-[11px] text-muted-foreground"
            >
              Node.js 22+ or single binary
            </Badge>
          </motion.div>

          <motion.h1
            initial={shouldReduceMotion ? false : { y: 14 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.55, delay: 0.05, ease: EASE_INSTRUMENT }}
            className="text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-5xl sm:leading-[1.06]"
          >
            Your terminal, with a coding agent that remembers.
          </motion.h1>

          <motion.p
            initial={shouldReduceMotion ? false : { y: 12 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.55, delay: 0.1, ease: EASE_INSTRUMENT }}
            className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            OpenAgent is an open-source AI coding agent. It reads, searches,
            edits, and runs code from your terminal. It remembers your
            preferences, your projects, and past sessions.
          </motion.p>

          <motion.div
            initial={shouldReduceMotion ? false : { y: 12 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.55, delay: 0.14, ease: EASE_INSTRUMENT }}
            className="flex flex-wrap items-center gap-3"
          >
            <Link
              href="/install"
              className={cn(
                buttonVariants({ size: "lg" }),
                "min-h-11 gap-2 px-5 font-semibold"
              )}
            >
              <span>Get Started</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <a
              href={SITE_LINKS.github}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "min-h-11 gap-1.5 px-5 font-medium"
              )}
            >
              <span>View on GitHub</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
          </motion.div>

          <motion.div
            initial={shouldReduceMotion ? false : { y: 10 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.55, delay: 0.18, ease: EASE_INSTRUMENT }}
          >
            <CodeBlock
              code="npx @anirudhmkdev/openagent"
              language="bash"
              title="Run without installing"
            />
          </motion.div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Open source · MIT License · Runs on Node.js 22+ or as a single
            binary · Works with Gemini, Anthropic, OpenAI, Ollama, OpenRouter,
            and more
          </p>
        </div>

        {/* Instrument-framed Hero Video with subtle scroll-scrubbed depth */}
        <motion.div
          style={
            shouldReduceMotion ? undefined : { scale: videoScale, y: videoY }
          }
          className="relative min-w-0 p-2 sm:p-3"
        >
          {/* Precision corner reticles */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 size-3 border-t-2 border-l-2 border-primary/70"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 size-3 border-t-2 border-r-2 border-primary/70"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 size-3 border-b-2 border-l-2 border-primary/70"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 size-3 border-r-2 border-b-2 border-primary/70"
          />

          <HeroVideo />
        </motion.div>
      </div>
    </section>
  );
}

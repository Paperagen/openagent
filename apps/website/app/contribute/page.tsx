import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { Callout } from "@/components/site/callout";
import { CodeBlock } from "@/components/site/code-block";
import { SITE_LINKS } from "@/lib/site-data";

export const metadata: Metadata = {
  title: "Contribute",
  description:
    "Build OpenAgent from source, run the Vitest test suite, check project scope, and open pull requests or security advisories.",
};

const REPO_LINKS = [
  { label: "GitHub repository", href: SITE_LINKS.github },
  { label: "Issue tracker", href: SITE_LINKS.issues },
  { label: "Contributing guide (CONTRIBUTING.md)", href: SITE_LINKS.contributing },
  { label: "Code of Conduct (CODE_OF_CONDUCT.md)", href: SITE_LINKS.codeOfConduct },
  { label: "Security policy (SECURITY.md)", href: SITE_LINKS.security },
  { label: "Private security advisories", href: SITE_LINKS.advisories },
  { label: "Changelog (CHANGELOG.md)", href: SITE_LINKS.changelog },
  { label: "License (LICENSE)", href: SITE_LINKS.license },
] as const;

export default function ContributePage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      {/* 8.1 Header */}
      <header className="border-b border-border pb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Build OpenAgent with us
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          OpenAgent is open source under the MIT License. Bug reports, feature
          ideas, and pull requests are welcome.
        </p>
      </header>

      <div className="mt-10 space-y-12">
        {/* 8.2 Development Commands */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Development commands
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Run <code>npm run verify</code> before opening a pull request. If
            you produce both Node bundles and the standalone executable, run{" "}
            <code>npm run build:bin</code> after <code>npm run build</code>{" "}
            because <code>tsup</code> clears <code>dist/</code>.
          </p>
          <CodeBlock
            code={`npm run typecheck    # Type check\nnpm test             # Run the test suite\nnpm run build        # Build dist/cli.js and dist/index.js\nnpm run build:bin    # Build the standalone executable\nnpm run verify       # typecheck + test + build`}
            language="bash"
          />
        </section>

        {/* 8.3 Project Status */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Project status
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            The test suite has 15 test files and 99 tests. It covers tools,
            permissions, memory, sessions, undo, providers, and the terminal UI.
          </p>
          <Callout tone="info" title="Test environment scope">
            Live calls to remote model servers were not tested in the build
            environment. They were tested with mock models and automated UI
            tests.
          </Callout>
        </section>

        {/* 8.4 Links */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Project links
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {REPO_LINKS.map((item) => (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent/50"
              >
                <span className="group-hover:text-primary">{item.label}</span>
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground group-hover:text-primary"
                  aria-hidden="true"
                />
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

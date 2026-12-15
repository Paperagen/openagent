import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/site/callout";
import { CodeBlock } from "@/components/site/code-block";
import { InstallMethodSwitcher } from "@/components/site/install-method-switcher";
import { SITE_LINKS } from "@/lib/site-data";
import { cn } from "cn";

export const metadata: Metadata = {
  title: "Install",
  description:
    "Install OpenAgent with npx, global npm, standalone binaries for macOS/Linux and Windows, or build from source.",
};

const INSTALL_ANCHORS = [
  { id: "npx", label: "Try with npx" },
  { id: "npm", label: "Install with npm" },
  { id: "binary", label: "Standalone binary" },
  { id: "source", label: "Build from source" },
  { id: "compile-binary", label: "Build your own binary" },
  { id: "next-step", label: "Connect a provider" },
] as const;

export default function InstallPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      {/* 4.1 Header */}
      <header className="border-b border-border pb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Install OpenAgent
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          OpenAgent needs Node.js 22 or newer, or you can use the standalone
          binary with no Node.js at all. Install <code>git</code> too: undo
          snapshots use it.
        </p>

        <div className="mt-6 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">Requirements</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-mode-build"
                aria-hidden="true"
              />
              <span>
                Node.js 22 or newer (or Bun 1.4 or newer to build a binary)
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-mode-build"
                aria-hidden="true"
              />
              <span>
                <code>git</code> (used by shadow-git undo snapshots)
              </span>
            </li>
          </ul>
        </div>

        <InstallMethodSwitcher />

        <nav
          aria-label="Install methods"
          className="mt-6 flex flex-wrap gap-2"
        >
          {INSTALL_ANCHORS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-10 space-y-12">
        {/* 4.2 Option 1 */}
        <section id="npx" className="scroll-mt-24 space-y-3">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Option 1: Run without installing
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Try it now with npx.
          </p>
          <CodeBlock code="npx @anirudhmkdev/openagent" language="bash" />
        </section>

        {/* 4.3 Option 2 */}
        <section id="npm" className="scroll-mt-24 space-y-3">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Option 2: Install with npm
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Install it once and run <code>openagent</code> from any folder.
          </p>
          <CodeBlock
            code={`npm install -g @anirudhmkdev/openagent\nopenagent --version`}
            language="bash"
          />
        </section>

        {/* 4.4 Option 3 */}
        <section id="binary" className="scroll-mt-24 space-y-4">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Option 3: Standalone binary
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Download one file. No Node.js needed. Check the published{" "}
              <code>.sha256</code> file, then put the binary on your{" "}
              <code>PATH</code>.
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">
                macOS / Linux
              </h3>
              <CodeBlock
                code={`curl -fsSLO "https://github.com/Paperagen/openagent/releases/latest/download/openagent-linux-x64"\nchmod +x openagent-linux-x64 && ./openagent-linux-x64 --version`}
                language="bash"
              />
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">Windows</h3>
              <CodeBlock
                code={`Invoke-WebRequest -Uri "https://github.com/Paperagen/openagent/releases/latest/download/openagent-windows-x64.exe" -OutFile openagent.exe\n.\\openagent.exe --version`}
                language="powershell"
              />
            </div>
          </div>

          <div>
            <a
              href={SITE_LINKS.releases}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <span>Latest release on GitHub</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </section>

        {/* 4.5 Option 4 */}
        <section id="source" className="scroll-mt-24 space-y-3">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Option 4: Build from source
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Clone the repo and build it yourself.
          </p>
          <CodeBlock
            code={`git clone https://github.com/Paperagen/openagent.git OpenAgent_cli\ncd OpenAgent_cli\nnpm install\nnpm run build\nnpm test\nnode dist/cli.js --help\nnpm link`}
            language="bash"
          />
        </section>

        {/* 4.6 Option 5 */}
        <section id="compile-binary" className="scroll-mt-24 space-y-4">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Option 5: Build your own binary
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Bun compiles OpenAgent into one executable file. Run{" "}
              <code>build:bin</code> after <code>build</code>, because{" "}
              <code>build</code> clears the <code>dist/</code> folder.
            </p>
          </div>
          <CodeBlock
            code={`npm run build\nnpm run build:bin\n./dist/openagent --help`}
            language="bash"
          />
          <Callout tone="info">
            On Windows the compiled executable is{" "}
            <code>dist\openagent.exe</code>.
          </Callout>
        </section>

        {/* 4.7 Next Step */}
        <section
          id="next-step"
          className="scroll-mt-24 rounded-2xl border border-border bg-card p-6 sm:p-8"
        >
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Connect a provider
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            On first start, OpenAgent opens a provider picker. Enter your key
            there and it is saved in{" "}
            <code>~/.openagent/credentials.json</code>. You can also set an
            environment variable or edit your config by hand.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/docs#providers"
              className={cn(
                buttonVariants({ size: "lg" }),
                "min-h-11 gap-2 px-5 font-semibold"
              )}
            >
              <span>Provider setup guide</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href="/docs#quick-start"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "min-h-11 gap-2 px-5 font-medium"
              )}
            >
              <span>Quick start</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

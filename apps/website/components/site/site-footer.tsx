import Link from "next/link";
import { SITE_LINKS } from "@/lib/site-data";
import { BrandMark } from "@/components/site/brand-mark";

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-[#0d121a]">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.35fr_1fr_1fr_1fr]">
          <div className="space-y-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 font-semibold tracking-tight text-foreground hover:text-primary"
            >
              <BrandMark />
              <span>OpenAgent</span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              The open-source AI coding agent for your terminal.
            </p>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-foreground">Product</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li>
                <Link
                  href="/features"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Features
                </Link>
              </li>
              <li>
                <Link
                  href="/install"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Install
                </Link>
              </li>
              <li>
                <Link
                  href="/docs"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Docs
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-foreground">Reference</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li>
                <Link
                  href="/reference#commands"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Commands
                </Link>
              </li>
              <li>
                <Link
                  href="/reference#config"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Config
                </Link>
              </li>
              <li>
                <Link
                  href="/reference#shortcuts"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Shortcuts
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-foreground">Community</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li>
                <a
                  href={SITE_LINKS.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  GitHub
                </a>
              </li>
              <li>
                <a
                  href={SITE_LINKS.issues}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Issues
                </a>
              </li>
              <li>
                <Link
                  href="/contribute"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Contributing
                </Link>
              </li>
              <li>
                <a
                  href={SITE_LINKS.license}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  License
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>MIT License © 2026 Paperagen</p>
          <div className="flex flex-wrap gap-4">
            <Link
              href="/troubleshooting"
              className="transition-colors hover:text-foreground"
            >
              Troubleshooting
            </Link>
            <Link
              href="/contribute"
              className="transition-colors hover:text-foreground"
            >
              Source &amp; tests
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion, useScroll, useSpring } from "motion/react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { cn } from "cn";
import { NAV_ITEMS, SITE_LINKS } from "@/lib/site-data";
import { BrandMark } from "@/components/site/brand-mark";
import { ThemeSwitch } from "@/components/site/theme-switch";

export function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 160,
    damping: 30,
    mass: 0.35,
  });

  useEffect(() => {
    if (!menuOpen) return;

    closeBtnRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        toggleBtnRef.current?.focus();
        return;
      }

      if (e.key === "Tab" && menuRef.current) {
        const focusables = menuRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
    toggleBtnRef.current?.focus();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-[var(--header-bg)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-2.5 rounded-md px-1 font-semibold tracking-tight text-foreground transition-colors hover:text-link"
        >
          <BrandMark />
          <span className="text-[17px]">OpenAgent</span>
        </Link>

        <nav aria-label="Main navigation" className="hidden md:block">
          <ul className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active =
                pathname === item.href ||
                pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150",
                      active
                        ? "bg-accent text-link"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <ThemeSwitch />
          <a
            href={SITE_LINKS.github}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-ring/50 hover:bg-accent"
          >
            <span>GitHub</span>
            <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
          <a
            href={SITE_LINKS.npm}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-ring/50 hover:bg-accent"
          >
            <span>npm</span>
            <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <ThemeSwitch />
          <button
            ref={toggleBtnRef}
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-accent"
          >
            {menuOpen ? (
              <X className="size-5" aria-hidden="true" />
            ) : (
              <Menu className="size-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Hairline scroll telemetry indicator */}
      {!shouldReduceMotion ? (
        <motion.div
          aria-hidden="true"
          style={{ scaleX: smoothProgress, transformOrigin: "0%" }}
          className="pointer-events-none h-[2px] w-full bg-link"
        />
      ) : null}

      {menuOpen ? (
        <div
          ref={menuRef}
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Site navigation"
          className="border-t border-border bg-background px-4 py-4 md:hidden"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Navigation
            </span>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={closeMenu}
              aria-label="Close navigation menu"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
            >
              <X className="size-3.5" aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>
          <nav aria-label="Mobile navigation">
            <ul className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center rounded-lg px-3 py-2 text-base font-medium transition-colors",
                        active
                          ? "bg-accent text-link"
                          : "text-foreground hover:bg-accent/70"
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
              <li>
                <Link
                  href="/contribute"
                  onClick={() => setMenuOpen(false)}
                  aria-current={pathname === "/contribute" ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center rounded-lg px-3 py-2 text-base font-medium transition-colors",
                    pathname === "/contribute"
                      ? "bg-accent text-link"
                      : "text-foreground hover:bg-accent/70"
                  )}
                >
                  Contribute
                </Link>
              </li>
            </ul>
          </nav>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-4">
            <a
              href={SITE_LINKS.github}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-accent"
            >
              <span>GitHub</span>
              <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </a>
            <a
              href={SITE_LINKS.npm}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-accent"
            >
              <span>npm</span>
              <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </a>
          </div>
        </div>
      ) : null}
    </header>
  );
}

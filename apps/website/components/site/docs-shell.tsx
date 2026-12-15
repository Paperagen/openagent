"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "cn";

export interface TocItem {
  id: string;
  label: string;
}

export interface SidebarGroup {
  title: string;
  links: readonly {
    href: string;
    label: string;
  }[];
}

interface DocsShellProps {
  pageTitle: string;
  pageLead: string;
  sidebarGroups: readonly SidebarGroup[];
  toc: readonly TocItem[];
  currentPath: string;
  children: React.ReactNode;
}

export function DocsShell({
  pageTitle,
  pageLead,
  sidebarGroups,
  toc,
  currentPath,
  children,
}: DocsShellProps) {
  const [activeId, setActiveId] = useState<string>(toc[0]?.id ?? "");

  useEffect(() => {
    const elements = toc
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) =>
              a.boundingClientRect.top - b.boundingClientRect.top
          );
        const top = visible[0];
        if (top?.target.id) {
          setActiveId(top.target.id);
        }
      },
      {
        rootMargin: "-96px 0px -65% 0px",
        threshold: 0.05,
      }
    );

    for (const el of elements) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [toc]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)_200px] lg:gap-10">
        {/* Left Navigation Sidebar */}
        <aside
          aria-label="Documentation sections"
          className="hidden lg:block"
        >
          <div className="sticky top-24 space-y-6">
            {sidebarGroups.map((group) => (
              <div key={group.title} className="space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  {group.title}
                </p>
                <ul className="space-y-1 border-l border-border pl-3">
                  {group.links.map((link) => {
                    const isSamePageAnchor = link.href.startsWith("#");
                    const isActivePage =
                      link.href === currentPath ||
                      (isSamePageAnchor && activeId === link.href.slice(1));
                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          className={cn(
                            "block rounded-md px-2 py-1 text-sm transition-colors",
                            isActivePage
                              ? "font-medium text-primary"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {link.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </aside>

        {/* Main Article Column */}
        <div className="min-w-0">
          <header className="border-b border-border pb-8">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {pageTitle}
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {pageLead}
            </p>

            {/* Mobile Jump Strip */}
            <nav
              aria-label="Jump to section"
              className="mt-6 flex flex-wrap gap-2 lg:hidden"
            >
              {toc.map((item) => (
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

          <article className="mt-8 space-y-14">{children}</article>
        </div>

        {/* Right On-This-Page TOC */}
        <aside aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-24 space-y-2.5">
            <p className="text-xs font-semibold text-foreground">
              On this page
            </p>
            <ul className="space-y-1.5 border-l border-border pl-3">
              {toc.map((item) => {
                const isActive = activeId === item.id;
                return (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      aria-current={isActive ? "location" : undefined}
                      className={cn(
                        "block py-0.5 text-xs leading-relaxed transition-colors",
                        isActive
                          ? "font-medium text-primary"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

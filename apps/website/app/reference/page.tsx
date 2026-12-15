import type { Metadata } from "next";
import { CodeBlock } from "@/components/site/code-block";
import {
  DocsShell,
  type SidebarGroup,
  type TocItem,
} from "@/components/site/docs-shell";
import { ReferenceCommandsAndShortcuts } from "@/components/site/reference-filter";
import {
  CLI_FLAGS,
  CONFIG_TOML_EXAMPLE,
  DATA_FILES,
  ENV_VARS,
  KEYBOARD_SHORTCUTS,
  SLASH_COMMANDS,
} from "@/lib/site-data";

export const metadata: Metadata = {
  title: "Reference",
  description:
    "Complete reference for OpenAgent CLI flags, config.toml settings, 26 slash commands, keyboard shortcuts, environment variables, and ~/.openagent data files.",
};

const REFERENCE_SIDEBAR: readonly SidebarGroup[] = [
  {
    title: "Reference",
    links: [
      { href: "#flags", label: "CLI flags" },
      { href: "#config", label: "Config file" },
      { href: "#commands", label: "Slash commands" },
      { href: "#shortcuts", label: "Keyboard shortcuts" },
      { href: "#env-vars", label: "Environment variables" },
      { href: "#data-files", label: "Data files" },
    ],
  },
  {
    title: "Guides",
    links: [
      { href: "/docs", label: "Documentation hub" },
      { href: "/features", label: "Features" },
      { href: "/troubleshooting", label: "Troubleshooting" },
    ],
  },
];

const REFERENCE_TOC: readonly TocItem[] = [
  { id: "flags", label: "CLI flags" },
  { id: "config", label: "Config file" },
  { id: "commands", label: "Slash commands" },
  { id: "shortcuts", label: "Keyboard shortcuts" },
  { id: "env-vars", label: "Environment variables" },
  { id: "data-files", label: "Data files" },
];

export default function ReferencePage() {
  return (
    <DocsShell
      pageTitle="Reference"
      pageLead="Every CLI flag, configuration key, slash command, keyboard shortcut, environment variable, and local data file."
      sidebarGroups={REFERENCE_SIDEBAR}
      toc={REFERENCE_TOC}
      currentPath="/reference"
    >
      {/* 6.1 CLI Flags */}
      <section id="flags" className="scroll-mt-24 space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          CLI flags
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-table-head">
                <th
                  scope="col"
                  className="px-4 py-3 font-semibold text-foreground"
                >
                  Flag
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-semibold text-foreground"
                >
                  What it does
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {CLI_FLAGS.map((row) => (
                <tr key={row.flag} className="align-top">
                  <td className="px-4 py-3 font-mono text-xs text-link sm:text-[13px] whitespace-nowrap">
                    {row.flag}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {row.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6.2 Config File */}
      <section id="config" className="scroll-mt-24 space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Config file
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          Edit <code>~/.openagent/config.toml</code> for all projects, or{" "}
          <code>./.openagent/config.toml</code> for one project.
        </p>
        <CodeBlock
          code={CONFIG_TOML_EXAMPLE}
          language="toml"
          title="~/.openagent/config.toml"
        />
      </section>

      {/* 6.3 Slash Commands + 6.4 Keyboard Shortcuts */}
      <ReferenceCommandsAndShortcuts
        commands={SLASH_COMMANDS}
        shortcuts={KEYBOARD_SHORTCUTS}
      />

      {/* 6.5 Environment Variables */}
      <section id="env-vars" className="scroll-mt-24 space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Environment variables
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-table-head">
                <th
                  scope="col"
                  className="px-4 py-3 font-semibold text-foreground"
                >
                  Variable
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-semibold text-foreground"
                >
                  What it does
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ENV_VARS.map((row) => (
                <tr key={row.name} className="align-top">
                  <td className="px-4 py-3 font-mono text-xs text-link sm:text-[13px]">
                    {row.name}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {row.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6.6 Data Files */}
      <section id="data-files" className="scroll-mt-24 space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Data files
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          OpenAgent keeps all local data in <code>~/.openagent/</code>.
        </p>
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {DATA_FILES.map((item) => (
            <div
              key={item.path}
              className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <code className="self-start text-xs sm:text-[13px]">
                {item.path}
              </code>
              <span className="text-sm text-muted-foreground">
                {item.description}
              </span>
            </div>
          ))}
        </div>
      </section>
    </DocsShell>
  );
}

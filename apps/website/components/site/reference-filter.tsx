"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";

interface ReferenceFilterProps {
  commands: readonly { command: string; description: string }[];
  shortcuts: readonly { keys: string; action: string }[];
}

export function ReferenceCommandsAndShortcuts({
  commands,
  shortcuts,
}: ReferenceFilterProps) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();

  const filteredCommands = useMemo(() => {
    if (!normalized) return commands;
    return commands.filter(
      (item) =>
        item.command.toLowerCase().includes(normalized) ||
        item.description.toLowerCase().includes(normalized)
    );
  }, [commands, normalized]);

  const filteredShortcuts = useMemo(() => {
    if (!normalized) return shortcuts;
    return shortcuts.filter(
      (item) =>
        item.keys.toLowerCase().includes(normalized) ||
        item.action.toLowerCase().includes(normalized)
    );
  }, [shortcuts, normalized]);

  return (
    <div className="space-y-12">
      <div className="space-y-2">
        <label
          htmlFor="reference-filter"
          className="block text-sm font-medium text-foreground"
        >
          Filter slash commands and keyboard shortcuts
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id="reference-filter"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search e.g. /memory, Tab, Ctrl+X, undo..."
            className="min-h-11 w-full rounded-lg border border-input bg-card pr-10 pl-10 text-sm text-foreground placeholder:text-muted-foreground/75 focus:border-ring"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute top-1/2 right-2 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <section id="commands" className="scroll-mt-24 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Slash commands
          </h2>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {filteredCommands.length} / {commands.length}
          </span>
        </div>

        {filteredCommands.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
            No slash commands match &ldquo;{query}&rdquo;.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-table-head">
                  <th
                    scope="col"
                    className="px-4 py-3 font-semibold text-foreground"
                  >
                    Command
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-semibold text-foreground"
                  >
                    Description
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredCommands.map((row) => (
                  <tr key={row.command} className="align-top">
                    <td className="px-4 py-3 font-mono text-xs text-link sm:text-[13px] whitespace-nowrap">
                      {row.command}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {row.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="shortcuts" className="scroll-mt-24 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Keyboard shortcuts
          </h2>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {filteredShortcuts.length} / {shortcuts.length}
          </span>
        </div>

        {filteredShortcuts.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
            No keyboard shortcuts match &ldquo;{query}&rdquo;.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-table-head">
                  <th
                    scope="col"
                    className="px-4 py-3 font-semibold text-foreground"
                  >
                    Key / Prefix
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-semibold text-foreground"
                  >
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredShortcuts.map((row) => (
                  <tr key={row.keys} className="align-top">
                    <td className="px-4 py-3 font-mono text-xs text-foreground sm:text-[13px] whitespace-nowrap">
                      {row.keys}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {row.action}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

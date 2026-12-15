import React, { useCallback, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, usePaste, useWindowSize } from "ink";
import {
  PROVIDERS,
  createProfile,
  curatedModels,
  deleteProfile,
  discoverModels,
  getProvider,
  keyForProfile,
  loadProfiles,
  maskSecret,
  setActiveProfile,
  testConnection,
  updateProfile,
  type ConnectionTest,
  type ProviderDescriptor,
  type ProviderProfile,
} from "../providers/index.js";
import { getBreakpoint, middleTruncate, useTheme } from "./tokens.js";

/**
 * `/provider` wizard. Owns all step state; only the confirm step writes to
 * disk. See `docs/ui/PROVIDER_WIZARD_SPEC.md`.
 */

export interface ProviderWizardResult {
  /** True when profiles/credentials changed and the caller should re-resolve config. */
  readonly changed: boolean;
  readonly message: string;
}

export interface ProviderWizardProps {
  readonly isActive?: boolean;
  /** `/provider` opens the menu; first run drops straight into the preset picker. */
  readonly initialStep?: "menu" | "preset";
  readonly onClose: (result: ProviderWizardResult) => void;
}

interface Draft {
  readonly editId: string | null;
  readonly providerId: string;
  readonly name: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
  readonly existingKey: string;
}

type FieldName = "name" | "baseUrl" | "model" | "apiKey";

type Step =
  | { readonly kind: "menu"; readonly selected: number }
  | { readonly kind: "preset"; readonly query: string; readonly selected: number }
  | { readonly kind: "credential"; readonly draft: Draft; readonly value: string; readonly hint: string }
  | {
      readonly kind: "model";
      readonly draft: Draft;
      readonly status: "loading" | "ready" | "fallback";
      readonly models: readonly string[];
      readonly query: string;
      readonly selected: number;
    }
  | {
      readonly kind: "confirm";
      readonly draft: Draft;
      readonly testing: boolean;
      readonly test: ConnectionTest | null;
      readonly error: string;
    }
  | {
      readonly kind: "field";
      readonly draft: Draft;
      readonly field: FieldName;
      readonly value: string;
    }
  | { readonly kind: "delete"; readonly profile: ProviderProfile }
  | { readonly kind: "test"; readonly label: string; readonly status: "loading" | "done"; readonly detail: string }
  | { readonly kind: "done"; readonly message: string; readonly changed: boolean };

const DIRECT_IDS = new Set(["gemini", "anthropic", "openai", "deepseek", "mistral", "xai"]);
const MODEL_WINDOW = 10;

function presetGroup(descriptor: ProviderDescriptor): "LOCAL" | "DIRECT" | "GATEWAYS" {
  if (descriptor.transport === "local") return "LOCAL";
  if (DIRECT_IDS.has(descriptor.id)) return "DIRECT";
  return "GATEWAYS";
}

/** Truncate to the column width first, then pad: `padEnd` alone never shrinks long values. */
function padColumn(text: string, width: number): string {
  return middleTruncate(text, Math.max(5, width)).padEnd(width);
}

function envKeyFor(descriptor: ProviderDescriptor): { key: string; envVar: string } {
  for (const name of descriptor.envVars) {
    const value = (process.env[name] ?? "").trim();
    if (value && !value.toLowerCase().startsWith("your-")) {
      return { key: value, envVar: name };
    }
  }
  return { key: "", envVar: descriptor.envVars[0] ?? "API key" };
}

function needsKey(descriptor: ProviderDescriptor, baseUrl: string): boolean {
  if (descriptor.transport === "local") return false;
  const lower = baseUrl.toLowerCase();
  return !(lower.includes("localhost") || lower.includes("127.0.0.1"));
}

function draftForNew(descriptor: ProviderDescriptor): Draft {
  const env = envKeyFor(descriptor);
  return {
    editId: null,
    providerId: descriptor.id,
    name: descriptor.label,
    baseUrl: descriptor.baseUrl,
    model: descriptor.defaultModel,
    apiKey: env.key,
    existingKey: "",
  };
}

function draftForEdit(profile: ProviderProfile): Draft {
  return {
    editId: profile.id,
    providerId: profile.providerId,
    name: profile.name,
    baseUrl: profile.baseUrl,
    model: profile.model,
    apiKey: "",
    existingKey: keyForProfile(profile.id),
  };
}

function liveMask(value: string, maskChar: string): string {
  if (!value) return "";
  const bullet = (n: number): string => maskChar.repeat(n);
  if (value.length <= 4) return bullet(value.length);
  return `${bullet(Math.min(24, Math.max(4, value.length - 4)))}${value.slice(-4)}`;
}

function currentKey(draft: Draft): string {
  return draft.apiKey || draft.existingKey;
}

function boundWindow(selected: number, total: number, size: number): number {
  return Math.max(0, Math.min(selected - Math.floor(size / 2), Math.max(0, total - size)));
}

export const ProviderWizard: React.FC<ProviderWizardProps> = ({
  isActive = true,
  initialStep = "menu",
  onClose,
}) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const cols = columns || 80;
  const tier = getBreakpoint(cols);
  const compact = tier === "compact";
  const maskChar = glyphs.isUtf8 ? "•" : "*";

  const [profiles, setProfiles] = useState<ProviderProfile[]>(() => loadProfiles().profiles);
  const [step, setStep] = useState<Step>(() =>
    initialStep === "preset"
      ? { kind: "preset", query: "", selected: 0 }
      : { kind: "menu", selected: 0 },
  );
  const discoveryToken = useRef(0);

  const refreshProfiles = useCallback(() => {
    const file = loadProfiles();
    setProfiles(file.profiles);
    return file.profiles;
  }, []);

  const startDiscovery = useCallback((draft: Draft, query = "") => {
    const descriptor = getProvider(draft.providerId);
    if (!descriptor) {
      setStep({
        kind: "confirm",
        draft,
        testing: false,
        test: null,
        error: `Unknown provider '${draft.providerId}'.`,
      });
      return;
    }
    const token = discoveryToken.current + 1;
    discoveryToken.current = token;
    setStep({ kind: "model", draft, status: "loading", models: [], query, selected: 0 });
    void discoverModels({
      descriptor,
      baseUrl: draft.baseUrl,
      apiKey: currentKey(draft),
    }).then((models) => {
      if (discoveryToken.current !== token) return;
      setStep((prev) => {
        if (prev.kind !== "model") return prev;
        if (models.length > 0) {
          return { ...prev, status: "ready", models, selected: 0 };
        }
        return {
          ...prev,
          status: "fallback",
          models: curatedModels(descriptor, draft.model),
          selected: 0,
        };
      });
    });
  }, []);

  const runTest = useCallback((draft: Draft) => {
    const descriptor = getProvider(draft.providerId);
    if (!descriptor) return;
    setStep((prev) =>
      prev.kind === "confirm" ? { ...prev, testing: true, test: null, error: "" } : prev,
    );
    void testConnection({
      descriptor,
      baseUrl: draft.baseUrl,
      apiKey: currentKey(draft),
    }).then((test) => {
      setStep((prev) => (prev.kind === "confirm" ? { ...prev, testing: false, test } : prev));
    });
  }, []);

  const save = useCallback((draft: Draft) => {
    const descriptor = getProvider(draft.providerId);
    const name = draft.name.trim() || descriptor?.label || draft.providerId;
    const model = draft.model.trim() || descriptor?.defaultModel || "";
    try {
      let profile: ProviderProfile;
      if (draft.editId) {
        profile = updateProfile(draft.editId, {
          providerId: draft.providerId,
          name,
          baseUrl: draft.baseUrl,
          model,
          ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
          ...(descriptor ? { apiFormat: descriptor.quirks.apiFormat } : {}),
        });
        setActiveProfile(profile.id);
      } else {
        profile = createProfile({
          providerId: draft.providerId,
          name,
          baseUrl: draft.baseUrl,
          model,
          apiKey: draft.apiKey,
          ...(descriptor ? { apiFormat: descriptor.quirks.apiFormat } : {}),
        });
      }
      refreshProfiles();
      setStep({
        kind: "done",
        message: `Provider saved: ${profile.name} · ${profile.model}`,
        changed: true,
      });
    } catch (err) {
      setStep({
        kind: "confirm",
        draft,
        testing: false,
        test: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, [refreshProfiles]);

  const activate = useCallback(
    (profile: ProviderProfile) => {
      try {
        setActiveProfile(profile.id);
        refreshProfiles();
        setStep({
          kind: "done",
          message: `Switched to ${profile.name} · ${profile.model}.`,
          changed: true,
        });
      } catch (err) {
        setStep({
          kind: "done",
          message: err instanceof Error ? err.message : String(err),
          changed: false,
        });
      }
    },
    [refreshProfiles],
  );

  const testSaved = useCallback((profile: ProviderProfile) => {
    const descriptor = getProvider(profile.providerId);
    if (!descriptor) {
      setStep({ kind: "test", label: profile.name, status: "done", detail: "Unknown provider." });
      return;
    }
    setStep({
      kind: "test",
      label: profile.name,
      status: "loading",
      detail: "Checking reachability…",
    });
    void testConnection({
      descriptor,
      baseUrl: profile.baseUrl,
      apiKey: keyForProfile(profile.id),
      customHeaders: profile.customHeaders,
    }).then((result) => {
      setStep({ kind: "test", label: profile.name, status: "done", detail: result.detail });
    });
  }, []);

  const close = useCallback(
    (result: ProviderWizardResult) => {
      discoveryToken.current += 1;
      onClose(result);
    },
    [onClose],
  );

  const filteredPresets = useMemo(() => {
    if (step.kind !== "preset") return [];
    const q = step.query.trim().toLowerCase();
    const list = PROVIDERS.filter(
      (p) =>
        !q ||
        p.label.toLowerCase().includes(q) ||
        p.id.includes(q) ||
        p.baseUrl.toLowerCase().includes(q),
    );
    const order = { LOCAL: 0, DIRECT: 1, GATEWAYS: 2 } as const;
    return [...list].sort(
      (a, b) =>
        order[presetGroup(a)] - order[presetGroup(b)] ||
        a.label.localeCompare(b.label),
    );
  }, [step]);

  const filteredModels = useMemo(() => {
    if (step.kind !== "model") return [];
    const q = step.query.trim().toLowerCase();
    if (!q) return step.models;
    return step.models.filter((m) => m.toLowerCase().includes(q));
  }, [step]);

  const selectedProfile = step.kind === "menu" ? profiles[step.selected] : undefined;

  usePaste(
    (pasted) => {
      const clean = pasted.replace(/[\r\n]+/g, "").trim();
      if (!clean) return;
      if (step.kind === "credential") {
        const next = `${step.value}${clean}`;
        setStep({ ...step, value: next });
      } else if (step.kind === "field") {
        const next = `${step.value}${clean}`;
        setStep({ ...step, value: next });
      }
    },
    { isActive: isActive && (step.kind === "credential" || step.kind === "field") },
  );

  useInput(
    (input, key) => {
      const isEnter = key.return;
      const isEsc = key.escape;
      const isCtrlC = key.ctrl && input === "c";
      const isBack = key.backspace || key.delete;

      if (isCtrlC) {
        close(
          step.kind === "done"
            ? { changed: step.changed, message: step.message }
            : { changed: false, message: "" },
        );
        return;
      }

      if (step.kind === "menu") {
        if (isEsc) {
          close({ changed: false, message: "" });
          return;
        }
        if (key.upArrow || input === "k") {
          setStep({
            ...step,
            selected: profiles.length > 0 ? (step.selected - 1 + profiles.length) % profiles.length : 0,
          });
          return;
        }
        if (key.downArrow || input === "j") {
          setStep({
            ...step,
            selected: profiles.length > 0 ? (step.selected + 1) % profiles.length : 0,
          });
          return;
        }
        if (input === "a") {
          setStep({ kind: "preset", query: "", selected: 0 });
          return;
        }
        if (isEnter) {
          if (selectedProfile) activate(selectedProfile);
          else setStep({ kind: "preset", query: "", selected: 0 });
          return;
        }
        if (input === "e" && selectedProfile) {
          setStep({
            kind: "confirm",
            draft: draftForEdit(selectedProfile),
            testing: false,
            test: null,
            error: "",
          });
          return;
        }
        if (input === "d" && selectedProfile) {
          setStep({ kind: "delete", profile: selectedProfile });
          return;
        }
        if (input === "t" && selectedProfile) {
          testSaved(selectedProfile);
        }
        return;
      }

      if (step.kind === "preset") {
        if (isEsc) {
          setStep({ kind: "menu", selected: 0 });
          return;
        }
        if (key.upArrow || (input === "k" && !step.query)) {
          setStep({
            ...step,
            selected: filteredPresets.length > 0 ? (step.selected - 1 + filteredPresets.length) % filteredPresets.length : 0,
          });
          return;
        }
        if (key.downArrow || (input === "j" && !step.query)) {
          setStep({
            ...step,
            selected: filteredPresets.length > 0 ? (step.selected + 1) % filteredPresets.length : 0,
          });
          return;
        }
        if (isEnter) {
          const descriptor = filteredPresets[Math.min(step.selected, Math.max(0, filteredPresets.length - 1))];
          if (!descriptor) return;
          const draft = draftForNew(descriptor);
          if (!needsKey(descriptor, draft.baseUrl)) {
            startDiscovery(draft);
            return;
          }
          const env = envKeyFor(descriptor);
          setStep({
            kind: "credential",
            draft,
            value: env.key,
            hint: env.key ? `Found ${env.envVar}. Enter to use it or paste another key.` : `Stored in ~/.openagent/credentials.json, never in config.toml.`,
          });
          return;
        }
        if (isBack) {
          setStep({ ...step, query: step.query.slice(0, -1), selected: 0 });
          return;
        }
        if (input && !key.ctrl && !key.meta) {
          setStep({ ...step, query: step.query + input, selected: 0 });
        }
        return;
      }

      if (step.kind === "credential") {
        if (isEsc) {
          setStep({ kind: "preset", query: "", selected: 0 });
          return;
        }
        if (isEnter) {
          if (!step.value.trim()) return;
          startDiscovery({ ...step.draft, apiKey: step.value.trim() });
          return;
        }
        if (isBack) {
          setStep({ ...step, value: step.value.slice(0, -1) });
          return;
        }
        if (input && !key.ctrl && !key.meta) {
          setStep({ ...step, value: step.value + input });
        }
        return;
      }

      if (step.kind === "model") {
        if (isEsc) {
          const descriptor = getProvider(step.draft.providerId);
          const keyHint = descriptor && needsKey(descriptor, step.draft.baseUrl);
          if (step.draft.editId || !keyHint) {
            setStep({
              kind: "confirm",
              draft: step.draft,
              testing: false,
              test: null,
              error: "",
            });
          } else {
            const env = descriptor ? envKeyFor(descriptor) : { key: "", envVar: "API key" };
            setStep({
              kind: "credential",
              draft: step.draft,
              value: step.draft.apiKey || env.key,
              hint: `Stored in ~/.openagent/credentials.json, never in config.toml.`,
            });
          }
          return;
        }
        const manualRow = filteredModels.length;
        if (key.upArrow || (input === "k" && !step.query)) {
          const total = filteredModels.length + 1;
          setStep({ ...step, selected: (step.selected - 1 + total) % total });
          return;
        }
        if (key.downArrow || (input === "j" && !step.query)) {
          const total = filteredModels.length + 1;
          setStep({ ...step, selected: (step.selected + 1) % total });
          return;
        }
        if (isEnter) {
          let model = filteredModels[step.selected];
          if (step.selected === manualRow || !model) {
            model = step.query.trim() || step.draft.model;
          }
          if (!model) {
            setStep({
              kind: "field",
              draft: step.draft,
              field: "model",
              value: "",
            });
            return;
          }
          setStep({
            kind: "confirm",
            draft: { ...step.draft, model },
            testing: false,
            test: null,
            error: "",
          });
          return;
        }
        if (isBack) {
          setStep({ ...step, query: step.query.slice(0, -1), selected: 0 });
          return;
        }
        if (input && !key.ctrl && !key.meta) {
          setStep({ ...step, query: step.query + input, selected: 0 });
        }
        return;
      }

      if (step.kind === "field") {
        if (isEsc) {
          setStep({
            kind: "confirm",
            draft: step.draft,
            testing: false,
            test: null,
            error: "",
          });
          return;
        }
        if (isEnter) {
          const value = step.value.trim();
          const draft: Draft = {
            ...step.draft,
            ...(step.field === "name" && value ? { name: value } : {}),
            ...(step.field === "baseUrl" && value ? { baseUrl: value } : {}),
            ...(step.field === "model" && value ? { model: value } : {}),
            ...(step.field === "apiKey" ? { apiKey: value } : {}),
          };
          setStep({ kind: "confirm", draft, testing: false, test: null, error: "" });
          return;
        }
        if (isBack) {
          setStep({ ...step, value: step.value.slice(0, -1) });
          return;
        }
        if (input && !key.ctrl && !key.meta) {
          setStep({ ...step, value: step.value + input });
        }
        return;
      }

      if (step.kind === "confirm") {
        if (isEsc) {
          const descriptor = getProvider(step.draft.providerId);
          if (step.draft.editId) {
            setStep({ kind: "menu", selected: 0 });
            return;
          }
          if (descriptor && needsKey(descriptor, step.draft.baseUrl)) {
            const env = envKeyFor(descriptor);
            setStep({
              kind: "credential",
              draft: step.draft,
              value: step.draft.apiKey || env.key,
              hint: "Stored in ~/.openagent/credentials.json, never in config.toml.",
            });
            return;
          }
          setStep({ kind: "preset", query: "", selected: 0 });
          return;
        }
        if (isEnter) {
          save(step.draft);
          return;
        }
        if (input === "t") {
          runTest(step.draft);
          return;
        }
        if (input === "n") {
          setStep({ kind: "field", draft: step.draft, field: "name", value: step.draft.name });
          return;
        }
        if (input === "b") {
          setStep({ kind: "field", draft: step.draft, field: "baseUrl", value: step.draft.baseUrl });
          return;
        }
        if (input === "m") {
          startDiscovery(step.draft);
          return;
        }
        if (input === "k") {
          setStep({ kind: "field", draft: step.draft, field: "apiKey", value: "" });
        }
        return;
      }

      if (step.kind === "delete") {
        if (input === "y") {
          const wasActive = loadProfiles().activeProfileId === step.profile.id;
          deleteProfile(step.profile.id);
          refreshProfiles();
          setStep({
            kind: "done",
            message: wasActive
              ? `Deleted "${step.profile.name}". No provider is active; run /provider to choose one.`
              : `Deleted "${step.profile.name}".`,
            changed: true,
          });
          return;
        }
        if (input === "n" || isEsc) {
          setStep({ kind: "menu", selected: 0 });
        }
        return;
      }

      if (step.kind === "test") {
        if (isEnter || isEsc) {
          setStep({ kind: "menu", selected: 0 });
        }
        return;
      }

      if (step.kind === "done") {
        if (isEnter || isEsc) {
          close({ changed: step.changed, message: step.message });
        }
      }
    },
    { isActive },
  );

  const titleHint = compact
    ? "↑↓ Enter Esc"
    : step.kind === "preset" || step.kind === "model"
      ? "↑/↓ move · Enter select · type to filter · Esc back"
      : "Esc back";
  const borderColor = noColor ? undefined : tokens.primary;
  const panel = (title: string, children: React.ReactNode): React.JSX.Element => (
    <Box
      borderStyle={glyphs.borderStyle}
      borderColor={borderColor}
      flexDirection="column"
      paddingX={1}
    >
      <Box>
        <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
          {title}
        </Text>
        <Text color={noColor ? undefined : tokens.muted}>{`  ${titleHint}`}</Text>
      </Box>
      {children}
    </Box>
  );

  if (step.kind === "menu") {
    const winStart = boundWindow(step.selected, profiles.length, 8);
    const visible = profiles.slice(winStart, winStart + 8);
    const maxModel = Math.max(18, cols - 18);
    const activeId = loadProfiles().activeProfileId;
    const profileRow = (profile: ProviderProfile, active: boolean, state: string): string => {
      if (compact) {
        return `${active ? glyphs.dot : " "} ${profile.name} · ${middleTruncate(profile.model, maxModel)}`;
      }
      const nameCol = 18;
      const idCol = 14;
      const modelCol = Math.max(12, cols - 4 - (3 + 1 + 1 + nameCol + 1 + idCol + 1 + 1) - state.length);
      return `${active ? glyphs.dot : " "} ${padColumn(profile.name, nameCol)} ${padColumn(profile.providerId, idCol)} ${padColumn(profile.model, modelCol)} ${state}`;
    };
    return panel("Providers", (
      <>
        {profiles.length === 0 ? (
          <Text color={noColor ? undefined : tokens.muted}>
            {"No saved providers. Press a to add one."}
          </Text>
        ) : (
          visible.map((profile, idx) => {
            const index = winStart + idx;
            const current = index === step.selected;
            const active = profile.id === activeId;
            const descriptor = getProvider(profile.providerId);
            const state = [active ? "active" : "", descriptor?.transport === "local" ? "local" : ""]
              .filter(Boolean)
              .join(" · ");
            const row = profileRow(profile, active, state);
            return (
              <Box key={profile.id} backgroundColor={current && !noColor ? tokens.menuCurBg : undefined}>
                <Text
                  bold={current}
                  inverse={current && noColor}
                  color={noColor ? undefined : current ? tokens.menuCurFg : undefined}
                >
                  {`${current ? " >" : "  "} ${row}`}
                </Text>
              </Box>
            );
          })
        )}
        <Box marginTop={1}>
          <Text color={noColor ? undefined : tokens.muted}>
            {compact
              ? "a add · Enter activate · e d t · Esc close"
              : "[a] Add   [Enter] Activate   [e] Edit   [d] Delete   [t] Test   [Esc] Close"}
          </Text>
        </Box>
      </>
    ));
  }

  if (step.kind === "preset") {
    const winStart = boundWindow(step.selected, filteredPresets.length, MODEL_WINDOW);
    const visible = filteredPresets.slice(winStart, winStart + MODEL_WINDOW);
    const presetRowLabel = (descriptor: ProviderDescriptor): string => {
      const labelCol = compact ? 14 : 18;
      const label = padColumn(descriptor.label, labelCol);
      return compact ? label : `${label} ${padColumn(descriptor.baseUrl, 40)}`;
    };
    let lastGroup = "";
    return panel("Choose a provider", (
      <>
        {profiles.length === 0 ? (
          <Text color={noColor ? undefined : tokens.muted}>
            {"Connect a model provider to start. You can change this anytime with /provider."}
          </Text>
        ) : null}
        <Box>
          <Text color={noColor ? undefined : tokens.muted}>{"Search: "}</Text>
          <Text>{step.query}</Text>
          <Text inverse>{isActive ? " " : ""}</Text>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          {visible.length === 0 ? (
            <Text color={noColor ? undefined : tokens.muted}>{"  (no matching providers)"}</Text>
          ) : (
            visible.map((descriptor, idx) => {
              const index = winStart + idx;
              const current = index === step.selected;
              const group = presetGroup(descriptor);
              const showGroup = group !== lastGroup;
              lastGroup = group;
              const badge =
                descriptor.transport === "local"
                  ? "Local"
                  : descriptor.id === "gemini"
                    ? "Free tier"
                    : "";
              return (
                <React.Fragment key={descriptor.id}>
                  {showGroup ? (
                    <Text bold={!noColor} color={noColor ? undefined : tokens.muted}>{`  ${group}`}</Text>
                  ) : null}
                  <Box backgroundColor={current && !noColor ? tokens.menuCurBg : undefined}>
                    <Text
                      bold={current}
                      inverse={current && noColor}
                      color={noColor ? undefined : current ? tokens.menuCurFg : undefined}
                    >
                      {`${current ? " >" : "  "} ${presetRowLabel(descriptor)} ${badge}`}
                    </Text>
                  </Box>
                </React.Fragment>
              );
            })
          )}
        </Box>
        <Text color={noColor ? undefined : tokens.muted}>
          {`Showing ${Math.min(winStart + 1, Math.max(1, filteredPresets.length))}-${winStart + visible.length} of ${filteredPresets.length}`}
        </Text>
      </>
    ));
  }

  if (step.kind === "credential") {
    const descriptor = getProvider(step.draft.providerId);
    return panel(`Connect ${descriptor?.label ?? step.draft.providerId}`, (
      <>
        <Text>{"API key"}</Text>
        <Box>
          <Text color={noColor ? undefined : tokens.primary}>{"> "}</Text>
          <Text>{liveMask(step.value, maskChar)}</Text>
          <Text inverse>{isActive ? " " : ""}</Text>
        </Box>
        <Text color={noColor ? undefined : tokens.muted}>{step.hint}</Text>
        {descriptor?.setupUrl && !compact ? (
          <Text color={noColor ? undefined : tokens.muted}>{`Get a key: ${descriptor.setupUrl}`}</Text>
        ) : null}
        <Text color={noColor ? undefined : tokens.muted}>{"Enter continue · Esc back"}</Text>
      </>
    ));
  }

  if (step.kind === "model") {
    const descriptor = getProvider(step.draft.providerId);
    const winStart = boundWindow(step.selected, filteredModels.length + 1, MODEL_WINDOW);
    const visible = filteredModels.slice(winStart, winStart + MODEL_WINDOW);
    const manualIndex = filteredModels.length;
    const showManual = manualIndex >= winStart && manualIndex < winStart + MODEL_WINDOW;
    return panel("Choose a model", (
      <>
        <Text color={noColor ? undefined : tokens.muted}>
          {step.status === "loading"
            ? "Discovering models…"
            : step.status === "fallback"
              ? "Couldn't list models for this provider. Pick one below or enter an id."
              : `${descriptor?.label ?? step.draft.providerId} · ${filteredModels.length} models`}
        </Text>
        <Box>
          <Text color={noColor ? undefined : tokens.muted}>{"Filter: "}</Text>
          <Text>{step.query}</Text>
          <Text inverse>{isActive ? " " : ""}</Text>
        </Box>
        <Box flexDirection="column">
          {step.status === "loading" ? null : (
            <>
              {visible.map((model, idx) => {
                const index = winStart + idx;
                const current = index === step.selected;
                return (
                  <Box key={model} backgroundColor={current && !noColor ? tokens.menuCurBg : undefined}>
                    <Text
                      bold={current}
                      inverse={current && noColor}
                      color={noColor ? undefined : current ? tokens.menuCurFg : undefined}
                    >
                      {`${current ? " >" : "  "} ${middleTruncate(model, Math.max(24, cols - 8))}`}
                    </Text>
                  </Box>
                );
              })}
              {showManual ? (
                <Box backgroundColor={step.selected === manualIndex && !noColor ? tokens.menuCurBg : undefined}>
                  <Text
                    bold={step.selected === manualIndex}
                    inverse={step.selected === manualIndex && noColor}
                    color={noColor ? undefined : step.selected === manualIndex ? tokens.menuCurFg : tokens.muted}
                  >
                    {`${step.selected === manualIndex ? " >" : "  "} ${
                      step.query.trim() ? `Use "${step.query.trim()}"` : "Enter manually…"
                    }`}
                  </Text>
                </Box>
              ) : null}
            </>
          )}
        </Box>
        <Text color={noColor ? undefined : tokens.muted}>{"↑/↓ move · Enter select · Esc back"}</Text>
      </>
    ));
  }

  if (step.kind === "field") {
    const label =
      step.field === "name"
        ? "Profile name"
        : step.field === "baseUrl"
          ? "Base URL"
          : step.field === "model"
            ? "Model id"
            : "API key (blank keeps the saved key)";
    return panel(`Edit ${label.toLowerCase()}`, (
      <>
        <Text>{label}</Text>
        <Box>
          <Text color={noColor ? undefined : tokens.primary}>{"> "}</Text>
          <Text>{step.field === "apiKey" ? liveMask(step.value, maskChar) : step.value}</Text>
          <Text inverse>{isActive ? " " : ""}</Text>
        </Box>
        <Text color={noColor ? undefined : tokens.muted}>{"Enter save · Esc back"}</Text>
      </>
    ));
  }

  if (step.kind === "confirm") {
    const draft = step.draft;
    const descriptor = getProvider(draft.providerId);
    const keyShown = draft.apiKey
      ? maskSecret(draft.apiKey)
      : draft.existingKey
        ? `${maskSecret(draft.existingKey)} (unchanged)`
        : "none";
    const testColor = !step.test
      ? undefined
      : step.test.status === "ok"
        ? tokens.success
        : tokens.error;
    return panel("Save provider", (
      <>
        {[
          ["Name", draft.name],
          ["Provider", descriptor?.label ?? draft.providerId],
          ["Base URL", draft.baseUrl],
          ["Model", draft.model],
          ["Key", keyShown],
        ].map(([k, v]) => (
          <Box key={k}>
            <Box width={compact ? 12 : 14} flexShrink={0}>
              <Text color={noColor ? undefined : tokens.muted}>{k}</Text>
            </Box>
            <Box flexGrow={1}>
              <Text>{v}</Text>
            </Box>
          </Box>
        ))}
        {step.testing ? (
          <Text color={noColor ? undefined : tokens.muted}>{"Testing connection…"}</Text>
        ) : step.test ? (
          <Text color={noColor ? undefined : testColor}>{step.test.detail}</Text>
        ) : null}
        {step.error ? <Text color={noColor ? undefined : tokens.error}>{step.error}</Text> : null}
        <Box marginTop={1}>
          <Text color={noColor ? undefined : tokens.muted}>
            {compact
              ? "n name · b url · m model · k key · t test · Enter save · Esc back"
              : "[n] Name   [b] Base URL   [m] Model   [k] Key   [t] Test connection   [Enter] Save   [Esc] back"}
          </Text>
        </Box>
      </>
    ));
  }

  if (step.kind === "delete") {
    return panel("Delete provider", (
      <>
        <Text>{`Delete profile "${step.profile.name}"? This removes its saved key.`}</Text>
        <Text color={noColor ? undefined : tokens.muted}>{"[y]es / [n]o (default)"}</Text>
      </>
    ));
  }

  if (step.kind === "test") {
    return panel(`Test · ${step.label}`, (
      <>
        <Text color={noColor ? undefined : tokens.muted}>{step.detail}</Text>
        <Text color={noColor ? undefined : tokens.muted}>{"Enter or Esc to return"}</Text>
      </>
    ));
  }

  return panel("Provider", (
    <>
      <Text>{step.message}</Text>
      <Text color={noColor ? undefined : tokens.muted}>{"Enter to close"}</Text>
    </>
  ));
};

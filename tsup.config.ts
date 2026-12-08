import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    cli: "src/cli.tsx",
    index: "src/index.ts",
  },
  format: ["esm"],
  target: "node22",
  platform: "node",
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
  external: ["better-sqlite3", "react-devtools-core"],
  banner: {
    js: "#!/usr/bin/env node",
  },
});

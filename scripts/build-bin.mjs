const outfile = process.env.OPENAGENT_BIN_OUTFILE ?? "dist/openagent";

const res = await Bun.build({
  entrypoints: ["src/cli.tsx"],
  compile: {
    outfile,
  },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  plugins: [
    {
      name: "openagent-bun-compile-stubs",
      setup(build) {
        build.onResolve({ filter: /^react-devtools-core$/ }, () => ({
          path: "react-devtools-core",
          namespace: "openagent-stub",
        }));
        build.onResolve({ filter: /^better-sqlite3$/ }, () => ({
          path: "better-sqlite3",
          namespace: "openagent-stub",
        }));
        build.onLoad({ filter: /.*/, namespace: "openagent-stub" }, (args) => {
          if (args.path === "react-devtools-core") {
            return {
              contents: "export default { initialize() {}, connectToDevTools() {} };",
              loader: "js",
            };
          }
          return {
            contents: "export default class BetterSqliteStub { constructor() { throw new Error('better-sqlite3 is unused in Bun binary; bun:sqlite is active'); } }",
            loader: "js",
          };
        });
      },
    },
  ],
});

if (!res.success) {
  for (const log of res.logs) {
    console.error(log);
  }
  process.exit(1);
}

console.log(`Compiled standalone binary: ${res.outputs.map((o) => o.path).join(", ")}`);


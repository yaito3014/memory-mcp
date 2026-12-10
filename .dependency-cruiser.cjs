/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "feature-entry-only",
      comment:
        "A feature is reached only through its entry point (package.json imports).",
      severity: "error",
      from: { path: "^src/([^/]+)/" },
      to: {
        path: "^src/[^/]+/",
        pathNot: ["^src/$1/", "^src/[^/]+/index\\.ts$", "^src/testing/"],
      },
    },
    {
      name: "root-to-feature-entry-only",
      comment:
        "The composition root wires features through their entry points.",
      severity: "error",
      from: { path: "^src/[^/]+$" },
      to: {
        path: "^src/[^/]+/",
        pathNot: ["^src/[^/]+/index\\.ts$"],
      },
    },
    {
      name: "test-support-only-in-tests",
      severity: "error",
      from: { path: "^src/", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/testing/" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: { extensions: [".ts", ".js", ".d.ts"] },
  },
};

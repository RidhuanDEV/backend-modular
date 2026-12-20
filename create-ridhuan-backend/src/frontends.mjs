// Shared by snapshot preparation before tsc and by the published CLI after tsc.
// Every frontend uses the same API contract, so each one fits every listed backend.
const guides = /** @type {const} */ (["AGENTS.md", "CLAUDE.md", "README.md", "DESIGN.md", "docs"]);
const common = /** @type {const} */ ([
  ".gitattributes", ".gitignore", ".dockerignore", ".env.example", ".prettierrc.json", ".prettierignore",
  "Dockerfile", "nginx.conf.template", "LICENSE", "package.json", "package-lock.json", "eslint.config.js",
  "tsconfig.json", "tsconfig.app.json", "public", "src", "template-features.json",
]);
const vite = /** @type {const} */ (["vite.config.ts", "index.html", "tsconfig.node.json"]);

export const frontends = /** @type {const} */ ({
  react: {
    id: "react", label: "React", hint: "TanStack Router, Query, Form and Table, Zod", source: "modular-react",
    guides, paths: [...common, ...vite, "tsr.config.json"],
  },
  vue: {
    id: "vue", label: "Vue", hint: "Vue Router, TanStack Query, Form and Table, Zod", source: "modular-vue",
    guides, paths: [...common, ...vite],
  },
  angular: {
    id: "angular", label: "Angular", hint: "Angular Router, TanStack Query, Form and Table, Zod", source: "modular-angular",
    guides, paths: [...common, "angular.json", "proxy.config.js", "tsconfig.spec.json"],
  },
});

export const frontendIds = Object.keys(frontends);

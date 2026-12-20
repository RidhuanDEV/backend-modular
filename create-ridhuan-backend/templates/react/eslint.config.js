import js from "@eslint/js";
import query from "@tanstack/eslint-plugin-query";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const nativeControls = ["button", "input", "select", "textarea", "dialog"];

export default defineConfig([
  globalIgnores(["dist", "src/routeTree.gen.ts"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      curly: ["error", "all"],
      "max-depth": ["error", 3],
      "no-console": "error",
      "no-alert": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        {
          allowNumber: true,
          allow: [{ name: "URLSearchParams", from: "lib" }],
        },
      ],
      // `as const` is allowed. Parse unknown data with Zod instead of casting it.
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      // TanStack Router redirects are thrown on purpose.
      "@typescript-eslint/only-throw-error": [
        "error",
        {
          allow: [
            {
              name: "Redirect",
              from: "package",
              package: "@tanstack/router-core",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
  },
  {
    files: ["src/{app,components,features,routes}/**/*.{ts,tsx}"],
    extends: [query.configs["flat/recommended"]],
  },
  {
    // Screens use the styled controls, so focus, errors and labels stay consistent.
    files: ["src/{features,routes}/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...nativeControls.map((name) => ({
          selector: `JSXOpeningElement[name.name="${name}"]`,
          message: `Use the component from src/components/ui instead of <${name}>.`,
        })),
      ],
    },
  },
]);

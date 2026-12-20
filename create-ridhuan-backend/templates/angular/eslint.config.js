import js from "@eslint/js";
import query from "@tanstack/eslint-plugin-query";
import angular from "angular-eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const message = "Use the styled control from src/components/ui instead.";

export default defineConfig([
  globalIgnores(["dist", ".angular"]),
  {
    files: ["src/**/*.ts"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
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
      // Angular components without logic are empty classes.
      "@typescript-eslint/no-extraneous-class": [
        "error",
        { allowWithDecorator: true },
      ],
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
      "@angular-eslint/prefer-on-push-component-change-detection": "error",
      "@angular-eslint/prefer-signals": "error",
    },
  },
  {
    files: ["src/{app,components,features}/**/*.ts"],
    extends: [query.configs["flat/recommended"]],
  },
  {
    files: ["**/*.html"],
    extends: [
      angular.configs.templateRecommended,
      angular.configs.templateAccessibility,
    ],
  },
  {
    // Screens use the styled controls, so focus, errors and labels stay consistent.
    files: ["src/features/**/*.html"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Element[name=/^(input|select|textarea|dialog)$/]",
          message,
        },
        {
          selector:
            'Element[name="button"]:not(:has(TextAttribute[name="appButton"]))',
          message,
        },
      ],
    },
  },
]);

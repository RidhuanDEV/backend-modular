import js from "@eslint/js";
import query from "@tanstack/eslint-plugin-query";
import vue from "eslint-plugin-vue";
import accessibility from "eslint-plugin-vuejs-accessibility";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const nativeControls = ["button", "input", "select", "textarea", "dialog"];

export default defineConfig([
  globalIgnores(["dist"]),
  {
    files: ["**/*.{ts,vue}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      vue.configs["flat/recommended"],
      accessibility.configs["flat/recommended"],
    ],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".vue"],
      },
    },
    rules: {
      // TypeScript already reports unknown names.
      "no-undef": "off",
      curly: ["error", "all"],
      "max-depth": ["error", 3],
      "no-console": "error",
      "no-alert": "error",
      "@typescript-eslint/consistent-type-imports": "error",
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
      "vue/block-lang": ["error", { script: { lang: "ts" } }],
      "vue/component-api-style": ["error", ["script-setup"]],
      "vue/define-props-declaration": ["error", "type-based"],
      "vue/define-emits-declaration": ["error", "type-literal"],
      "vue/no-v-html": "error",
      // Optional props are typed, so `undefined` needs no default.
      "vue/require-default-prop": "off",
      // Prettier owns the layout.
      "vue/html-self-closing": "off",
      "vue/max-attributes-per-line": "off",
      "vue/singleline-html-element-content-newline": "off",
      "vue/html-indent": "off",
      "vue/html-closing-bracket-newline": "off",
      "vuejs-accessibility/label-has-for": [
        "error",
        { required: { some: ["nesting", "id"] } },
      ],
    },
  },
  {
    files: ["src/{app,components,features}/**/*.{ts,vue}"],
    extends: [query.configs["flat/recommended"]],
  },
  {
    // FieldFrame adds the label. The app test proves it with axe.
    files: ["src/components/ui/{TextField,TextArea,SelectField}.vue"],
    rules: { "vuejs-accessibility/form-control-has-label": "off" },
  },
  {
    // Screens use the styled controls, so focus, errors and labels stay consistent.
    files: ["src/features/**/*.vue"],
    rules: {
      "vue/no-restricted-html-elements": [
        "error",
        ...nativeControls.map((element) => ({
          element,
          message: `Use the component from src/components/ui instead of <${element}>.`,
        })),
      ],
    },
  },
]);

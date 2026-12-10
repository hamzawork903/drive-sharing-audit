import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "coverage/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Test doubles implement async interfaces with synchronous data on
    // purpose: there is nothing to await, and faking one would hide bugs.
    files: ["test/fakes/**"],
    rules: { "@typescript-eslint/require-await": "off" },
  },
  // Plain-JS asset generators: nothing here is part of the typed program.
  {
    files: ["eslint.config.js", "scripts/assets/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      parserOptions: { projectService: false, project: false },
      globals: { process: "readonly", console: "readonly" },
    },
  },
);

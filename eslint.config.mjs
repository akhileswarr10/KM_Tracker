// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Shared ESLint base configuration for all packages.
 * Enforces the dependency direction from ARCHITECTURE.md section 1:
 *
 *   core, validators -> must NOT import next, react, @vkm/web
 *   validators       -> must NOT import @vkm/core, @vkm/db, @vkm/web
 *   tokens           -> must NOT import next, react, @vkm/web, @vkm/core, @vkm/db, @vkm/validators
 *   db               -> is the ONLY package allowed to import @prisma/client
 *   (web may import anything in the approved list)
 */

export const webOnlyImports = [
  { name: "next", message: "next is only allowed in @vkm/web" },
  { name: "next/*", message: "next/* is only allowed in @vkm/web" },
  { name: "react", message: "react is only allowed in @vkm/web" },
  { name: "react/*", message: "react/* is only allowed in @vkm/web" },
  { name: "react-dom", message: "react-dom is only allowed in @vkm/web" },
  { name: "react-dom/*", message: "react-dom/* is only allowed in @vkm/web" },
  { name: "@vkm/web", message: "@vkm/web must not be imported by packages" },
];

export const prismaOnlyInDb = {
  name: "@prisma/client",
  message: "@prisma/client must only be imported in @vkm/db",
};

export const packageRules = {
  core: {
    "no-restricted-imports": [
      "error",
      { paths: [...webOnlyImports, prismaOnlyInDb] },
    ],
  },
  validators: {
    "no-restricted-imports": [
      "error",
      {
        paths: [
          ...webOnlyImports,
          prismaOnlyInDb,
          { name: "@vkm/core", message: "validators must not import @vkm/core" },
          { name: "@vkm/db", message: "validators must not import @vkm/db" },
        ],
      },
    ],
  },
  tokens: {
    "no-restricted-imports": [
      "error",
      {
        paths: [
          ...webOnlyImports,
          prismaOnlyInDb,
          { name: "@vkm/core", message: "tokens must not import @vkm/core" },
          { name: "@vkm/db", message: "tokens must not import @vkm/db" },
          { name: "@vkm/validators", message: "tokens must not import @vkm/validators" },
        ],
      },
    ],
  },
  db: {
    "no-restricted-imports": [
      "error",
      {
        paths: webOnlyImports,
      },
    ],
  },
};

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["packages/core/**/*.ts"],
    rules: packageRules.core,
  },
  {
    files: ["packages/validators/**/*.ts"],
    rules: packageRules.validators,
  },
  {
    files: ["packages/tokens/**/*.ts"],
    rules: packageRules.tokens,
  },
  {
    files: ["packages/db/**/*.ts"],
    rules: packageRules.db,
  },
  {
    // Global: no console.log anywhere (use pino logger instead)
    files: ["**/*.ts", "**/*.tsx"],
    ignores: ["**/*.test.ts", "**/*.test.tsx", "**/vitest.config.*"],
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
    ],
  },
);

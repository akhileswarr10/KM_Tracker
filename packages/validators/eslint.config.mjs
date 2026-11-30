import baseConfig, { packageRules } from "../../eslint.config.mjs";

export default [
  ...baseConfig,
  {
    files: ["**/*.ts"],
    rules: packageRules.validators,
  },
];

import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// eslint-config-next 16 ships flat-config exports, so no FlatCompat wrapper is needed.
const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    // Tests reach into stored documents whose shape is "unknown" in the app's types; `any` is allowed there only.
    files: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    ignores: [".next/**", "out/**", "build/**", "node_modules/**", "next-env.d.ts"],
  },
];

export default eslintConfig;

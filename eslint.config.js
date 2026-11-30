import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/", "**/coverage/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["{client,shared}/src/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ThisExpression", message: "Keep browser application code functional." },
      ],
    },
  },
);

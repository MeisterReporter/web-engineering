import js from "@eslint/js";
import globals from "globals";
import prettier from "eslint-config-prettier";

export default [
    {
        ignores: ["node_modules/", "frontend/dist/", "backend/cache/"],
    },
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: {
                ...globals.browser,
                ...globals.node,
            },
        },
        rules: {
            eqeqeq: ["error", "always", {null: "ignore"}],
            "no-var": "error",
            "no-unused-vars": ["warn", {args: "none"}],
        },
    },
    prettier,
];

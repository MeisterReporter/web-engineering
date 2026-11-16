import {defineConfig} from "vitest/config";

export default defineConfig({
    test: {
        include: ["shared/**/*.test.js", "backend/**/*.test.js", "frontend/resources/js/**/*.test.js"],
        environment: "node",
    },
});

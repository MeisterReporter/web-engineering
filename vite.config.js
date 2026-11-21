import {defineConfig} from "vite";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
    root: "frontend",
    plugins: [tailwindcss()],
    resolve: {
        alias: {
            "@shared": path.resolve(import.meta.dirname, "shared"),
        },
    },
    server: {
        port: 5173,
        fs: {
            allow: [".."],
        },
        proxy: {
            "/api": "http://localhost:3000",
        },
    },
    build: {
        outDir: "dist",
        emptyOutDir: true,
        rollupOptions: {
            input: {
                main: path.resolve(import.meta.dirname, "frontend/index.html"),
                game: path.resolve(import.meta.dirname, "frontend/game.html"),
            },
        },
    },
});

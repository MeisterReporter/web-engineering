import {defineConfig, loadEnv} from "vite";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig(({mode}) => {
    // the dev server sends /api to the backend, on the port of PORT in .env like the backend itself
    const env = loadEnv(mode, import.meta.dirname, "");
    const backend = `http://localhost:${env.PORT || 3000}`;
    return {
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
                "/api": backend,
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
    };
});

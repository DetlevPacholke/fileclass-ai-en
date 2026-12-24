import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative paths so that the user interface also works behind a reverse proxy with a subpath
export default defineConfig({ root: "web", base: "./", plugins: [react()], build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0 } });

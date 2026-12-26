import { defineConfig } from "vite";

// GitHub Pages serves the app from /weather/, so asset paths need that prefix.
export default defineConfig({ base: "/weather/" });

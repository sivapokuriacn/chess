import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// On GitHub Pages the site lives at /<repo>/, so the workflow sets VITE_BASE.
// Locally VITE_BASE is empty and the base stays "/".
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || "/",
});

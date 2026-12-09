import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("../shared", import.meta.url)),
    },
  },
  build: {
    chunkSizeWarningLimit: 700, // only the lazy three.js chunk (~686 kB, Dashboard galaxy only) is above the default 500 kB
    rolldownOptions: {
      output: {
        // Split the vendor code that every page needs into long-cacheable chunks so the entry chunk stays small
        // (three.js is already isolated: it is only reached through the lazy galaxy import).
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\/](?:react|react-dom|scheduler)[\/]/, priority: 40 },
            { name: "router", test: /node_modules[\/](?:react-router|react-router-dom|@remix-run)[\/]/, priority: 30 },
            { name: "motion", test: /node_modules[\/](?:framer-motion|motion-dom|motion-utils)[\/]/, priority: 30 },
            { name: "cmdk", test: /node_modules[\/](?:cmdk|@radix-ui)[\/]/, priority: 30 },
            { name: "query", test: /node_modules[\/]@tanstack[\/]/, priority: 30 },
          ],
        },
      },
    },
  },
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    fs: { allow: [".."] }, // allow importing ../shared/fixtures
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: true },
    },
  },
});

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replaceAll("\\", "/");
          if (/\/node_modules\/recharts\//.test(normalizedId)) return "recharts-vendor";
          if (/\/node_modules\/d3-[^/]+\//.test(normalizedId)) return "d3-vendor";
        },
      },
    },
  },
});

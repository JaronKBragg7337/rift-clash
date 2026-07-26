import { defineConfig } from "vite";
import path from "path";

export default defineConfig({
  root: __dirname,
  resolve: {
    alias: {
      // Consume the shared package from source: its published build is CommonJS
      // for the Node server and cannot be evaluated directly in the browser.
      "@riftclash/shared": path.resolve(__dirname, "../shared/src/index.ts"),
      // The authoritative simulation has no Node dependencies, so the browser can
      // host a match itself. This is what makes a static deploy playable.
      "@riftclash/sim": path.resolve(__dirname, "../server/src")
    }
  },
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      "/socket.io": {
        target: "http://localhost:3001",
        ws: true
      },
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: "dist",
    target: "es2020"
  }
});

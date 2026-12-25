import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  // Config runs from the frontend directory, so "." reads frontend/.env* files.
  const env = loadEnv(mode, ".", "");
  // Root ("/") for local dev, Netlify and Docker. VITE_BASE lets a sub-path host
  // such as GitHub Pages ("/FreshKeep/") serve the same single-page app.
  const rawBase = env.VITE_BASE || "/";
  const base = `${rawBase.startsWith("/") ? rawBase : `/${rawBase}`}`.replace(/\/+$/, "") || "";
  const basePath = `${base}/`;

  return {
    base: basePath,
    plugins: [
      react(),
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["favicon.svg", "apple-touch-icon.png"],
        manifest: {
          name: "FreshKeep — Expiry & Return Manager",
          short_name: "FreshKeep",
          description: "Track expiry dates, catch supplier return deadlines early and recover more cashback.",
          theme_color: "#5b3df5",
          background_color: "#f7f5ff",
          display: "standalone",
          orientation: "portrait",
          start_url: basePath,
          scope: basePath,
          icons: [
            { src: `${basePath}icon-192.png`, sizes: "192x192", type: "image/png" },
            { src: `${basePath}icon-512.png`, sizes: "512x512", type: "image/png" },
            { src: `${basePath}icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
          navigateFallback: `${basePath}index.html`,
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    server: {
      port: 5173,
      host: "127.0.0.1",
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8000",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
    preview: {
      port: 4173,
      host: "127.0.0.1",
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: "./src/test/setup.ts",
      css: false,
    },
  };
});

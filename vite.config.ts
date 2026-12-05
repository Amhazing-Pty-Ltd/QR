import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Build stamp (house standard): the commit goes in the footer so a live
// site's version can be read from outside.
function commitSha(): string {
  const ci = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (ci) return ci;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "local";
  }
}

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Registered from src/main.tsx, so no inline script is injected and the
      // CSP can stay script-src 'self'.
      injectRegister: false,
      includeAssets: ["favicon.ico", "favicon-32.png", "apple-touch-icon.png", "bulb.svg", "bulb-dark.svg"],
      manifest: {
        name: "QR by Amhazing",
        short_name: "QR",
        description: "Turn a web address into a QR code. Works offline; sign in to keep your codes.",
        lang: "en-AU",
        start_url: "/",
        scope: "/",
        display: "standalone",
        theme_color: "#000000",
        background_color: "#ffffff",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        // "Share" a page from another app (Android) and it opens here as a QR code.
        shortcuts: [{ name: "Scan a QR code", short_name: "Scan", url: "/?scan=1" }],
        share_target: { action: "/", method: "GET", params: { title: "title", text: "text", url: "url" } },
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        navigateFallback: "/index.html",
        // The service worker must never answer for the API. Two reasons: the
        // Google sign-in callback is a NAVIGATION to /api/auth/callback/google,
        // which a SPA fallback would swallow; and personal data must never sit
        // in Cache Storage, where it outlives sign-out.
        navigateFallbackDenylist: [/^\/api\//, /^\/robots\.txt$/, /^\/\.well-known\//],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  define: {
    __BUILD_SHA__: JSON.stringify(commitSha()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  server: { proxy: { "/api": "http://localhost:8787" } },
});

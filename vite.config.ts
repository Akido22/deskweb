import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Set DESKWEB_BASE to "/deskweb/" for GitHub Pages project sites; the default
// root base keeps local development and the offline verification unchanged.
const base = process.env.DESKWEB_BASE || "/";

export default defineConfig({
  base,
  plugins: [
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["icons/icon-180.png"],
      manifest: {
        name: "DeskWeb",
        short_name: "DeskWeb",
        description: "Retro browser OS with DOS shell and Windows-like WM",
        theme_color: "#C3B091",
        background_color: "#000000",
        display: "standalone",
        start_url: base,
        scope: base,
        icons: [
          {
            src: "icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/icon-maskable-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icons/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico}"],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});

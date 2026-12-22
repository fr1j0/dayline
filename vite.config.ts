import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// The font packages list each file twice, as woff2 and as woff for browsers that lack it. The app's web view has read
// woff2 since long before macOS 13, so the woff copies stay out of the build, and out of the CSS that names them.
const woff2Only = (): Plugin => ({
  name: "woff2-only",
  enforce: "post",
  generateBundle(_, bundle) {
    for (const [name, file] of Object.entries(bundle)) {
      if (name.endsWith(".woff")) delete bundle[name];
      else if (file.type === "asset" && name.endsWith(".css")) {
        file.source = String(file.source).replace(/,\s*url\([^)]+\.woff\)\s*format\((["']?)woff\1\)/g, "");
      }
    }
  },
});

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), woff2Only()],
  // The app's version, from package.json, which Changesets raises at each release; shown beside the brand.
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version) },

  // One page, the menu-bar dropdown (index.html, Vite's default input). preview.html is dev-only and stays out of the build.

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));

import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// Serve real UI and generated DTOs without starting the native Wails bridge.
const root = fileURLToPath(new URL("../../", import.meta.url));
export default defineConfig({
  root,
  // Separate fixture servers must not invalidate each other's dependency cache.
  cacheDir: `node_modules/.vite-browser-${process.env.PLAYWRIGHT_PORT || "9346"}`,
  plugins: [tailwindcss(), svelte()],
  resolve: {
    alias: {
      "$bindings/managedruntime/manager": `${root}bindings/github.com/tnware/freehand-stt/internal/managedruntime/manager`,
      "$bindings/inference": `${root}bindings/go.tnw.sh/freehand/inference`,
      "$bindings/compatibility": `${root}bindings/go.tnw.sh/freehand/compatibility`,
      "$bindings/modelprofile": `${root}bindings/go.tnw.sh/freehand/modelprofile`,
      "$bindings/speechlanguage": `${root}bindings/go.tnw.sh/freehand/speechlanguage`,
      "$bindings/managedruntime": `${root}bindings/go.tnw.sh/freehand/managedruntime`,

      $lib: `${root}src/lib`,
      $bindings: `${root}bindings/github.com/tnware/freehand-stt/internal`,
    },
  },
  server: { host: "127.0.0.1", port: 9346, strictPort: true },
});

import tailwindcss from "@tailwindcss/vite";
import { configDefaults, defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import wails from "@wailsio/runtime/plugins/vite";
import path from "node:path";

// https://vitejs.dev/config/
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "tests/browser/**"] },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true
  },
  resolve: {
    alias: {
      "$bindings/managedruntime/manager": path.resolve("./bindings/github.com/tnware/freehand-stt/internal/managedruntime/manager"),
      "$bindings/inference": path.resolve("./bindings/go.tnw.sh/freehand/inference"),
      "$bindings/compatibility": path.resolve("./bindings/go.tnw.sh/freehand/compatibility"),
      "$bindings/modelprofile": path.resolve("./bindings/go.tnw.sh/freehand/modelprofile"),
      "$bindings/speechlanguage": path.resolve("./bindings/go.tnw.sh/freehand/speechlanguage"),
      "$bindings/managedruntime": path.resolve("./bindings/go.tnw.sh/freehand/managedruntime"),

      "@": path.resolve("./src"),
      "$lib": path.resolve("./src/lib"),
      "$bindings": path.resolve(
        "./bindings/github.com/tnware/freehand-stt/internal"
      )
    }
  },
  plugins: [tailwindcss(), svelte(), wails("./bindings")]
});

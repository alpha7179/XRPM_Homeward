import { defineConfig, type PluginOption } from "vite";
import react from "@vitejs/plugin-react";

// Local dev only: if the git-ignored ./dev-stub/vite-plugin.js exists, it injects a DebugPanel stub into
// the dev server so the game boots outside the platform. Other clones simply skip it.
const loadDevStub = async (): Promise<PluginOption> => {
  try {
    const path = String((import.meta as { url?: string }).url).replace(/vite\.config\.ts$/, "dev-stub/vite-plugin.js");
    return (await import(/* @vite-ignore */ path)).default();
  } catch {
    return null;
  }
};

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), await loadDevStub()],
  optimizeDeps: {
    // The active v7 entry has no bare package imports; avoid scanning the unused React/Phaser scaffold.
    noDiscovery: true,
    exclude: ["lucide-react"],
  },
  base: "./",
  build: {
    outDir: "dist",
    // Skip gzip-size reporting: our users don't optimize by bundle size,
    // and it only slows the build. Output is byte-identical.
    reportCompressedSize: false,
    // Game bundles (three/phaser) legitimately ship 1-3MB single chunks, so
    // the default 500 kB advisory fires on every build as noise. Keep the
    // warning only for genuinely pathological (5MB+) chunks.
    chunkSizeWarningLimit: 5000,
  },
}));

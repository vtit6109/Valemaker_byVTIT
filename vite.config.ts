import { defineConfig } from "vite";

// Keep Babylon's dynamic shader/loader imports lazy when extracting the vendor chunk.
const staticBabylon = new Set<string>();

// Cổng mặc định cho dev và preview: 5174/4174.
export default defineConfig({
  server: {
    host: "127.0.0.1", port: 5174, strictPort: true,
    // Giữ Host của trang để jsonGuard so Origin LAN đúng, không nới guard API.
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
  },
  preview: { host: "127.0.0.1", port: 4174, strictPort: true },
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id, { getModuleIds, getModuleInfo }) {
          if (id.includes('vite/preload-helper')) return 'preload';
          if (!id.includes('/node_modules/@babylonjs/')) return;
          if (!staticBabylon.size) {
            const entry = Array.from(getModuleIds()).find(path => path.endsWith('/src/engine/babylon.ts'));
            const visit = (path: string) => {
              if (staticBabylon.has(path)) return;
              staticBabylon.add(path);
              for (const dependency of getModuleInfo(path)?.importedIds ?? []) visit(dependency);
            };
            if (entry) visit(entry);
          }
          if (staticBabylon.has(id)) return 'babylon';
        },
      },
    },
  },
});

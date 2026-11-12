import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { cloudflare } from "@cloudflare/vite-plugin";

// DeepL (and every other paid API) is reached only through the authenticated Cloudflare Worker
// (VITE_WORKER_BASE_URL); there is deliberately no unauthenticated dev/preview proxy here.
export default defineConfig(() => {
  return {
    base: '/app/',
    plugins: [react(), cloudflare()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('firebase')) return 'firebase';
            if (id.includes('react') || id.includes('scheduler')) return 'react-vendor';
            return 'vendor';
          },
        },
      },
    },
    server: {
      port: 4173,
    },
  };
});
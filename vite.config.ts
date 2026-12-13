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
            // idb is needed by Firebase at startup; keeping it out of 'vendor' stops the whole vendor chunk
            // (rrule etc., only used by the calendar) from being preloaded on every visit.
            if (id.includes('firebase') || id.includes('/node_modules/idb/')) return 'firebase';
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
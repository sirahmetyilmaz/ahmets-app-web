import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

import { cloudflare } from "@cloudflare/vite-plugin";

const createDeepLProxyPlugin = (deeplApiKey: string): Plugin => {
  const handleTranslate = async (req: any, res: any) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ message: 'Method not allowed' }));
      return;
    }
    if (!deeplApiKey) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ message: 'DeepL API anahtarı eksik.' }));
      return;
    }
    const chunks: Uint8Array[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    const deeplUrls = deeplApiKey.endsWith(':fx')
      ? ['https://api-free.deepl.com/v2/translate', 'https://api.deepl.com/v2/translate']
      : ['https://api.deepl.com/v2/translate', 'https://api-free.deepl.com/v2/translate'];
    let lastStatus = 502;
    let lastBody = JSON.stringify({ message: 'DeepL servisine ulaşılamadı.' });
    for (const deeplUrl of deeplUrls) {
      try {
        const response = await fetch(deeplUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Authorization: `DeepL-Auth-Key ${deeplApiKey}`,
          },
          body,
        });
        const payloadText = await response.text();
        if (response.ok) {
          res.statusCode = response.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(payloadText);
          return;
        }
        lastStatus = response.status;
        lastBody = payloadText || JSON.stringify({ message: `Çeviri başarısız (${response.status})` });
      } catch {
        lastStatus = 502;
        lastBody = JSON.stringify({ message: 'DeepL servisine bağlanılamadı.' });
      }
    }
    res.statusCode = lastStatus;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(lastBody);
  };

  const attachMiddleware = (middlewares: any) => {
    middlewares.use('/api/deepl/translate', (req: any, res: any) => {
      void handleTranslate(req, res);
    });
  };

  return {
    name: 'deepl-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const deeplApiKey = String(env.VITE_DEEPL_API_KEY || '').trim();
  return {
    base: '/app/',
    plugins: [react(), createDeepLProxyPlugin(deeplApiKey), cloudflare()],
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
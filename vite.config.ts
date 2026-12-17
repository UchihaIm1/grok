import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { searchYouTube } from './server/youtube.mjs';

function youtubeApi(): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
    const url = req.url || '';
    if (!url.startsWith('/api/youtube/search')) {
      next();
      return;
    }
    try {
      const query = new URL(url, 'http://localhost').searchParams.get('q') || '';
      const videos = await searchYouTube(query);
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ videos }));
    } catch {
      res.statusCode = 502;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'search failed' }));
    }
  };
  return {
    name: 'youtube-search',
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/grok/' : './',
  plugins: [react(), youtubeApi()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  server: { host: '127.0.0.1', port: 5173 },
});

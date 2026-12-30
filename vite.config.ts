import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 生产由 server/index.mjs 在 5190 同时托管 dist 与 /api。
// 需要热更新时把 vite dev 起在 5191，proxy 会把 /api 转给 5190。
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5191,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:5190',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});


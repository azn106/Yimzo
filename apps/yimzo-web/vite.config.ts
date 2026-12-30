import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.PORT ?? 5174),
    proxy: {
      '/api': {
        target: process.env.YIMZO_API_ORIGIN ?? 'http://127.0.0.1:3101',
        changeOrigin: true,
      },
    },
  },
  build: { outDir: 'dist' },
});

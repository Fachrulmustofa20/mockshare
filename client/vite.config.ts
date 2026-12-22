import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 4784,
    proxy: {
      '/api': {
        target: 'http://localhost:1233',
        changeOrigin: true,
      },
      '/m': {
        target: 'http://localhost:1233',
        changeOrigin: true,
      },
    },
  },
});

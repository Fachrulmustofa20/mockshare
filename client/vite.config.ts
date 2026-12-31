import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const rootPkg = JSON.parse(
  readFileSync(resolve(__dirname, '../package.json'), 'utf-8')
) as { version?: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(rootPkg.version ?? '1.2.6'),
  },
  server: {
    port: 4784,
    proxy: {
      '/api': {
        target: 'http://localhost:6580',
        changeOrigin: true,
      },
      '/m': {
        target: 'http://localhost:6580',
        changeOrigin: true,
      },
    },
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// Portable isolated preview configuration: no remote or local Worker proxy.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '0.0.0.0',
    // Si ejecutas el frontend solo (npm run dev), las llamadas /api van al backend.
    proxy: { '/api': 'http://localhost:3000' },
  },
});

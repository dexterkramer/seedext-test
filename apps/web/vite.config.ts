import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { webConfig } from './src/config.ts';

const config = webConfig(process.env.VITE_API_PATH);
export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss()],
  server: { proxy: { [config.apiPath]: 'http://127.0.0.1:3000' } },
  preview: {
    cors: false,
    proxy: { [config.apiPath]: mode === 'compose' ? 'http://api:3000' : 'http://127.0.0.1:3000' },
    headers: {
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  },
  envPrefix: [],
  define: { 'import.meta.env.VITE_API_PATH': JSON.stringify(config.apiPath) },
}));

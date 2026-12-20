import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { webConfig } from './src/config.ts';

const config = webConfig(process.env.VITE_API_PATH);
export default defineConfig({
  plugins: [tailwindcss()],
  server: { proxy: { [config.apiPath]: 'http://127.0.0.1:3000' } },
  envPrefix: [],
  define: { 'import.meta.env.VITE_API_PATH': JSON.stringify(config.apiPath) },
});

import { defineConfig } from 'vite';
import { webConfig } from './src/config.ts';

const config = webConfig(process.env.VITE_API_PATH);
export default defineConfig({
  envPrefix: [],
  define: { 'import.meta.env.VITE_API_PATH': JSON.stringify(config.apiPath) },
});

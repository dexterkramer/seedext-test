import { createRoot } from 'react-dom/client';
import { App } from './App';
import { webConfig } from './config';

webConfig(import.meta.env.VITE_API_PATH);
const root = document.getElementById('root');
if (!root) throw new Error('Missing React root');
createRoot(root).render(<App />);

import { createRoot } from 'react-dom/client';
import { App } from './App';
import { BrowserRouter } from 'react-router';
import './styles.css';
import { language, t } from './i18n';

document.documentElement.lang = language;
document.title = t.common.title;
const root = document.getElementById('root');
if (!root) throw new Error('Missing React root');
createRoot(root).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);

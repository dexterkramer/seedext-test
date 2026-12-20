import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { App } from './App';

test('renders the web shell with the shared application name', () => {
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('<h1>Seedext</h1>');
  expect(html).toContain('Meeting review web app');
});

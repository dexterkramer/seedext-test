import { expect, test } from 'vitest';
import { resolveLanguage } from './i18n';
import en from './locales/en.json';
import fr from './locales/fr.json';

test('selects the first supported browser preference, defaulting to English', () => {
  expect(resolveLanguage(['de-DE', 'FR-ca', 'en'])).toBe('fr');
  expect(resolveLanguage(['en-GB', 'fr-FR'])).toBe('en');
  expect(resolveLanguage(['fr'])).toBe('fr');
  expect(resolveLanguage(['es'])).toBe('en');
  expect(resolveLanguage([])).toBe('en');
});

test('both catalogs contain the same nonempty messages', () => {
  function keys(catalog: Record<string, Record<string, string>>) {
    return Object.entries(catalog)
      .flatMap(([group, entries]) =>
        Object.entries(entries).map(([key, value]) => {
          expect(value.trim()).not.toBe('');
          return group + '.' + key;
        }),
      )
      .sort();
  }
  expect(keys(en)).toEqual(keys(fr));
});

import en from './locales/en.json';
import fr from './locales/fr.json';

export function resolveLanguage(preferences: readonly string[]) {
  for (const locale of preferences) {
    const language = locale.split('-')[0]?.toLowerCase();
    if (language === 'fr' || language === 'en') return language;
  }
  return 'en';
}

export const language = resolveLanguage(
  navigator.languages?.length ? navigator.languages : [navigator.language],
);
export const t: typeof en = { en, fr }[language];
export const percent = new Intl.NumberFormat(language, { style: 'percent' });
export const minutes = new Intl.NumberFormat(language, {
  style: 'unit',
  unit: 'minute',
  unitDisplay: 'short',
});

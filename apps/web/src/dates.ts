import { language } from './i18n';

export function dateLabel(iso: string, options: Intl.DateTimeFormatOptions) {
  return new Date(iso).toLocaleString(language, { timeZone: 'Europe/Paris', ...options });
}

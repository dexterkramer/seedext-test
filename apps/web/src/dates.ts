export function dateLabel(iso: string, options: Intl.DateTimeFormatOptions) {
  return new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', ...options });
}

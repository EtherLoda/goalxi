/**
 * "2 天前" / "2 days ago", in the reader's locale, without pulling a date
 * library in for one line.
 *
 * `Intl.RelativeTimeFormat` handles pluralisation and word order for us, so
 * the only decision left is which unit to stop at: minutes, then hours, then
 * days. Beyond a month we fall back to a date, because "8 months ago" is less
 * useful than the date itself when a feed only spans one season.
 */
export function relativeTimeFrom(
  iso: string | Date,
  now: Date,
  locale: string,
): string {
  const date = iso instanceof Date ? iso : new Date(iso);
  const diffMs = date.getTime() - now.getTime();
  if (Number.isNaN(diffMs)) return '';

  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const minutes = Math.round(diffMs / 60_000);

  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');

  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');

  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return formatter.format(days, 'day');

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

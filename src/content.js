// Helpers for content kept in one folder per language: src/content/<collection>/<lang>/<slug>.md,
// where the same slug in each language folder makes the files translations of each other.
// They work on the entries a site passes in (from getCollection()): the site decides what it reads
// and builds, these hold the rules. Plain JavaScript (types in content.d.ts), like i18n.js.

// An entry's language and slug, from its id: "es/001" is "es" and "001".
export const langOf = (entry) => entry.id.split('/')[0];
export const slugOf = (entry) => entry.id.split('/').slice(1).join('/');

// Whether a date is still in the future. A build decides this once, when it starts, so its pages,
// lists and feeds agree even if a date passes mid-build; the dev server (dev = true) reads the
// clock each time.
const BUILD_TIME = Date.now();
export function isScheduled(date, dev = false) {
  return date.getTime() > (dev ? Date.now() : BUILD_TIME);
}

// The languages, in the site's order, that have an entry with this slug among the entries passed
// in. A site passes only what it builds, so a page never links to a version that isn't built.
export function languagesOf(entries, slug, locales) {
  return locales.filter((lang) => entries.some((entry) => langOf(entry) === lang && slugOf(entry) === slug));
}

// The front matter at the top of a content file: a line `---`, the lines, a line `---`.
// The publish block finds a post's front matter with this same pattern.
export const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[\t ]*(\r?\n|$)/;

// True when `date` is a whole day in UTC, for a schema's check. The front matter's parser hands
// the schema a Date at midnight UTC for a date alone; a time of day is not that, and an invalid
// Date is not either.
export function isDateAlone(date) {
  return date instanceof Date && date.getTime() % 86_400_000 === 0;
}

// The date as written, `2026-12-01`, in UTC: for `<time datetime>`, structured data and the
// publish block. The last instant of a UTC day is still that day.
export function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

// Every language version of an entry has the same front matter, apart from the fields that are
// translated. Each version is compared with the original: the version in the language
// originalLang(entry) names (by default the entry's own `original` field), or the first version
// passed in when there is none in that language. Compared: every field except those in `except`,
// or, when given, only those in `only`. A field set in one file and not in the other is a
// difference. Values are compared as JSON with object keys sorted, dates as ISO strings. Throws on
// the first difference, naming both files, the field and both values, so a cover, date or setting
// changed in one language and forgotten in another stops the build instead of showing differently.
export function checkTranslations(entries, { except = [], only, originalLang = (entry) => entry.data.original } = {}) {
  const bySlug = new Map();
  for (const entry of entries) bySlug.set(slugOf(entry), [...(bySlug.get(slugOf(entry)) ?? []), entry]);
  const rule = only
    ? `${only.join(', ')} must be the same in every language`
    : except.length
      ? `Every field but ${except.join(', ')} must be the same in every language`
      : 'The front matter must be the same in every language';
  for (const versions of bySlug.values()) {
    const original = versions.find((entry) => langOf(entry) === originalLang(entry));
    const reference = original ?? versions[0];
    for (const entry of versions) {
      if (entry === reference) continue;
      const fields = only ?? [...new Set([...Object.keys(reference.data), ...Object.keys(entry.data)])].filter((f) => !except.includes(f));
      for (const field of fields) {
        const value = comparable(entry.data[field]);
        const expected = comparable(reference.data[field]);
        if (value === expected) continue;
        throw new Error(
          `${entry.filePath ?? entry.id}: ${field} is ${value ?? '(not set)'}, but in ${reference.filePath ?? reference.id}` +
          `${original ? ' (the original)' : ''} it is ${expected ?? '(not set)'}. ${rule}.`,
        );
      }
    }
  }
}

// A value as JSON with every object's keys in order, so two objects that differ only in key order
// compare equal. Dates become ISO strings (JSON does that by itself). undefined stays undefined.
const sortKeys = (key, value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  : value);
const comparable = (value) => (value === undefined ? undefined : JSON.stringify(value, sortKeys));

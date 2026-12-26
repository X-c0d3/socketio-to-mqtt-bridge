import { th } from './th';

export type Language = 'en' | 'th';
// The English text is the key, so a missing Thai translation is a type error.
export type Phrase = keyof typeof th;

const STORAGE_KEY = 'language';
const readSaved = (): Language => {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'th' ? 'th' : 'en';
  } catch {
    return 'en'; // storage is blocked
  }
};

export const locale = $state({ language: readSaved() });
document.documentElement.lang = locale.language;

export const setLanguage = (language: Language): void => {
  locale.language = language;
  document.documentElement.lang = language;
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The choice then lasts until the page closes.
  }
};

// Fills {name} placeholders from values.
export const t = (phrase: Phrase, values: Record<string, string | number> = {}): string =>
  (locale.language === 'th' ? th[phrase] : phrase as string).replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match));

/** Every site locale: its own name (endonym) and writing direction. */
export const LOCALES = {
  "pt-BR": { name: "Português (Brasil)", en: "Portuguese" },
  es: { name: "Español", en: "Spanish" },
  en: { name: "English", en: "English" },
  fr: { name: "Français", en: "French" },
  de: { name: "Deutsch", en: "German" },
  it: { name: "Italiano", en: "Italian" },
  nl: { name: "Nederlands", en: "Dutch" },
  pl: { name: "Polski", en: "Polish" },
  tr: { name: "Türkçe", en: "Turkish" },
  ru: { name: "Русский", en: "Russian" },
  uk: { name: "Українська", en: "Ukrainian" },
  ar: { name: "العربية", en: "Arabic", rtl: true },
  hi: { name: "हिन्दी", en: "Hindi" },
  ja: { name: "日本語", en: "Japanese" },
  ko: { name: "한국어", en: "Korean" },
  "zh-CN": { name: "简体中文", en: "Chinese (Simplified)" },
  "zh-TW": { name: "繁體中文", en: "Chinese (Traditional)" },
  id: { name: "Bahasa Indonesia", en: "Indonesian" },
  vi: { name: "Tiếng Việt", en: "Vietnamese" },
  th: { name: "ไทย", en: "Thai" },
  ms: { name: "Bahasa Melayu", en: "Malay" },
  sv: { name: "Svenska", en: "Swedish" },
  da: { name: "Dansk", en: "Danish" },
  no: { name: "Norsk", en: "Norwegian" },
  fi: { name: "Suomi", en: "Finnish" },
  cs: { name: "Čeština", en: "Czech" },
  ro: { name: "Română", en: "Romanian" },
  hu: { name: "Magyar", en: "Hungarian" },
  el: { name: "Ελληνικά", en: "Greek" },
  he: { name: "עברית", en: "Hebrew", rtl: true },
} as const satisfies Record<string, { name: string; en: string; rtl?: boolean }>;

export type LocaleCode = keyof typeof LOCALES;
export const LOCALE_CODES = Object.keys(LOCALES) as LocaleCode[];
export const isRtl = (l: string) => !!(LOCALES as Record<string, { rtl?: boolean }>)[l]?.rtl;

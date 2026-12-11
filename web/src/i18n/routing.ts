import { defineRouting } from "next-intl/routing";
import { LOCALE_CODES } from "./locales";
export const routing = defineRouting({ locales: LOCALE_CODES, defaultLocale: "pt-BR", localePrefix: "always" });
export type Locale = (typeof routing.locales)[number];

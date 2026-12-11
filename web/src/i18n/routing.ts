import { defineRouting } from "next-intl/routing";
export const routing = defineRouting({ locales: ["pt-BR", "es", "en"], defaultLocale: "pt-BR", localePrefix: "always" });
export type Locale = (typeof routing.locales)[number];

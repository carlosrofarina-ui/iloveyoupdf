import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";
import { clientMessages } from "@/i18n/client-messages";
import { isRtl } from "@/i18n/locales";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { BRAND, SITE_NAME, siteUrl } from "@/lib/seo";
import "../globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin", "latin-ext", "vietnamese"], variable: "--font-bricolage", weight: ["600", "800"] });
// Static weights: the variable Figtree renders wrong advance widths for "f"/"t" at 500 in Chromium
const body = Figtree({ subsets: ["latin", "latin-ext"], variable: "--font-figtree", weight: ["400", "500", "600", "700"] });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(siteUrl()),
    applicationName: SITE_NAME,
    formatDetection: { telephone: false },
    title: { default: t("title"), template: `%s · ${BRAND}` },
    description: t("description"),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FF2D46" },
    { media: "(prefers-color-scheme: dark)", color: "#1B2539" },
  ],
};

// Sets the theme class before paint to avoid a flash
const themeScript = `document.documentElement.classList.add('js');try{var t=localStorage.getItem('theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();
  const t = await getTranslations("nav");
  return (
    <html lang={locale} dir={isRtl(locale) ? "rtl" : "ltr"} className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh flex flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-ink text-white px-4 py-2 rounded-lg">
          {t("skip")}
        </a>
        <NextIntlClientProvider messages={clientMessages(messages)}>
          <Header />
          <main id="main" className="flex-1">{children}</main>
          <Footer />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

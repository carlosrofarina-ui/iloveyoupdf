import type { BreadcrumbList, SearchAction, FAQPage, HowTo, MobileApplication, Organization, WebApplication, WebSite, WithContext } from "schema-dts";
import { BRAND, SITE_NAME, abs } from "@/lib/seo";
import { RELEASES_URL } from "@/lib/release";

const REPO = "https://github.com/carlosrofarina-ui/iloveyoupdf";
const FREE = { "@type": "Offer", price: "0", priceCurrency: "USD" } as const;

export function organization(): WithContext<Organization> {
  return { "@context": "https://schema.org", "@type": "Organization", "@id": abs("/#organization"), name: SITE_NAME, url: abs("/"), logo: abs("/brand-symbol.png"), sameAs: [REPO] };
}

/** WebSite with a SearchAction: the home filters the tool list from ?q=. */
export function website(locale: string, description: string): WithContext<WebSite> {
  // "query-input" is Google's extension, not in schema-dts: a variable skips the excess-property check
  const search = { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: abs(`/${locale}?q={search_term_string}`) }, "query-input": "required name=search_term_string" } as const;
  return {
    "@context": "https://schema.org", "@type": "WebSite", "@id": abs("/#website"), name: SITE_NAME, url: abs(`/${locale}`), inLanguage: locale, description,
    publisher: { "@id": abs("/#organization") },
    potentialAction: search satisfies SearchAction,
  };
}

export function mobileApp(description: string, downloadUrl = RELEASES_URL): WithContext<MobileApplication> {
  return {
    "@context": "https://schema.org", "@type": "MobileApplication", name: `${BRAND} for Android`, operatingSystem: "Android", applicationCategory: "BusinessApplication",
    description, downloadUrl, installUrl: downloadUrl, offers: FREE, publisher: { "@id": abs("/#organization") },
  };
}

export type ToolLd = { locale: string; id: string; name: string; description: string; category: string; home: string; steps: { name: string; text: string }[]; faq: { q: string; a: string }[] };

export function toolGraph(t: ToolLd): [WithContext<WebApplication>, WithContext<HowTo>, WithContext<FAQPage>, WithContext<BreadcrumbList>] {
  const url = abs(`/${t.locale}/${t.id}`);
  return [
    {
      "@context": "https://schema.org", "@type": "WebApplication", name: t.name, url, description: t.description, inLanguage: t.locale,
      applicationCategory: "BusinessApplication", applicationSubCategory: t.category, operatingSystem: "Any", browserRequirements: "Requires JavaScript", isAccessibleForFree: true, offers: FREE,
      publisher: { "@id": abs("/#organization") },
    },
    {
      "@context": "https://schema.org", "@type": "HowTo", name: t.name, description: t.description, inLanguage: t.locale,
      step: t.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.name, text: s.text, url: `${url}#how-${i + 1}` })),
    },
    {
      "@context": "https://schema.org", "@type": "FAQPage", inLanguage: t.locale,
      mainEntity: t.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: t.home, item: abs(`/${t.locale}`) },
        { "@type": "ListItem", position: 2, name: t.category, item: abs(`/${t.locale}#tools`) },
        { "@type": "ListItem", position: 3, name: t.name, item: url },
      ],
    },
  ];
}

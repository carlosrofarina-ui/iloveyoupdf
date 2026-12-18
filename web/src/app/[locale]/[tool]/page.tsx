import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { getTool } from "@/lib/tools";
import { TOOL_ICONS } from "@/components/icons";
import { ToolRunner } from "@/components/ToolRunner";
import { ScanLoader } from "@/components/ScanLoader";
import { SignLoader } from "@/components/SignLoader";
import { ToolSeo } from "@/components/ToolSeo";
import { FAQS, STEPS } from "@/lib/related";
import type { CleanId } from "@/components/CleanTool";
import { JsonLd } from "@/components/JsonLd";
import { pageMetadata } from "@/lib/meta";
import { toolTitle } from "@/lib/seo";
import { toolGraph } from "@/lib/structured";
import { CleanLoader, CompareLoader, EditLoader, FlowLoader, DanfeLoader, FormsLoader, CadLoader, ConvertLoader, InvoiceLoader, SanitizeLoader, MarkdownLoader, PageToolLoader, MdPdfLoader, CsvLoader } from "@/components/ToolLoaders";

// Rendered per request so MAX_UPLOAD_MB can change at runtime
export const dynamic = "force-dynamic";

const maxMb = () => Number(process.env.MAX_UPLOAD_MB ?? 100);

export async function generateMetadata({ params }: { params: Promise<{ locale: string; tool: string }> }): Promise<Metadata> {
  const { locale, tool } = await params;
  if (!getTool(tool)) return {};
  const t = await getTranslations({ locale });
  const name = t(`tools.${tool}.name`);
  return pageMetadata({
    locale, path: `/${tool}`, image: `/${tool}/opengraph-image`,
    title: toolTitle(name, t("seo.tagline", { name })),
    description: `${t(`tools.${tool}.desc`)} ${t("seo.descSuffix")}`,
  });
}

export default async function ToolPage({ params }: { params: Promise<{ locale: string; tool: string }> }) {
  const { locale, tool: id } = await params;
  setRequestLocale(locale);
  const tool = getTool(id);
  if (!tool) notFound();
  const t = await getTranslations();
  const Icon = TOOL_ICONS[tool.id];
  const name = t(`tools.${tool.id}.name`);
  const ld = toolGraph({
    locale, id: tool.id, name, description: t(`tools.${tool.id}.desc`), category: t(`groups.${tool.group}`), home: t("seo.breadcrumbHome"),
    steps: STEPS.map((i) => ({ name: t(`seo.step${i}Name`), text: t(`seo.step${i}Text`, { name }) })),
    faq: FAQS.map((i) => ({ q: t(`seo.q${i}`, { name }), a: t(`seo.a${i}`, { name, mb: maxMb() }) })),
  });
  return (
    <div className={`tool-aura mx-auto ${tool.runner === "scan" || tool.runner === "sign" || tool.runner === "pages" || tool.runner === "edit" || tool.runner === "flow" || tool.runner === "forms" || tool.runner === "invoice" || tool.runner === "clean" || tool.runner === "mdpdf" ? "max-w-6xl" : tool.runner === "markdown" || tool.runner === "danfe" || tool.runner === "sanitize" || tool.runner === "csv" ? "max-w-4xl" : "max-w-3xl"} px-4 sm:px-6 pt-8`}>
      <Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-ink/75 dark:text-white/70 hover:text-heart-deep dark:hover:text-coral">
        <ArrowLeft className="size-4" aria-hidden /> {t("tool.back")}
      </Link>
      <div className="mt-6 flex items-start gap-5 reveal-in">
        <span className="size-14 shrink-0 grid place-items-center rounded-2xl hero-wash text-white drop-glow"><Icon className="size-7" aria-hidden /></span>
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">{name}</h1>
          <p className="mt-2 text-lg text-ink/80 dark:text-white/75">{t(`tools.${tool.id}.desc`)}</p>
        </div>
      </div>
      {tool.runner === "scan" ? <ScanLoader /> : tool.runner === "sign" ? <SignLoader />
        : tool.runner === "pages" ? <PageToolLoader toolId={tool.id as "remove-pages" | "extract-pages"} />
        : tool.runner === "markdown" ? <MarkdownLoader /> : tool.runner === "edit" ? <EditLoader /> : tool.runner === "flow" ? <FlowLoader /> : tool.runner === "compare" ? <CompareLoader /> : tool.runner === "forms" ? <FormsLoader /> : tool.runner === "invoice" ? <InvoiceLoader /> : tool.runner === "clean" ? <CleanLoader toolId={tool.id as CleanId} /> : tool.runner === "danfe" ? <DanfeLoader /> : tool.runner === "sanitize" ? <SanitizeLoader maxMb={maxMb()} /> : tool.runner === "mdpdf" ? <MdPdfLoader /> : tool.runner === "csv" ? <CsvLoader maxMb={maxMb()} /> : tool.runner === "cad" ? <CadLoader toolId={tool.id} /> : tool.runner === "convert" ? <ConvertLoader toolId={tool.id} /> : <ToolRunner toolId={tool.id} maxMb={maxMb()} />}
      <ToolSeo tool={tool} maxMb={maxMb()} />
      {ld.map((d, i) => <JsonLd key={i} data={d} />)}
    </div>
  );
}

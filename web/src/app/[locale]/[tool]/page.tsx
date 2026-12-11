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
import { EditLoader, FlowLoader, MarkdownLoader, PageToolLoader } from "@/components/ToolLoaders";

// Rendered per request so MAX_UPLOAD_MB can change at runtime
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; tool: string }> }): Promise<Metadata> {
  const { locale, tool } = await params;
  const t = await getTranslations({ locale, namespace: "tools" });
  if (!getTool(tool)) return {};
  return { title: t(`${tool}.name`), description: t(`${tool}.desc`) };
}

export default async function ToolPage({ params }: { params: Promise<{ locale: string; tool: string }> }) {
  const { locale, tool: id } = await params;
  setRequestLocale(locale);
  const tool = getTool(id);
  if (!tool) notFound();
  const t = await getTranslations();
  const Icon = TOOL_ICONS[tool.id];
  return (
    <div className={`mx-auto ${tool.runner === "scan" || tool.runner === "sign" || tool.runner === "pages" || tool.runner === "edit" || tool.runner === "flow" ? "max-w-6xl" : tool.runner === "markdown" ? "max-w-4xl" : "max-w-3xl"} px-4 sm:px-6 pt-8`}>
      <Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-ink/75 dark:text-white/70 hover:text-heart-deep dark:hover:text-coral">
        <ArrowLeft className="size-4" aria-hidden /> {t("tool.back")}
      </Link>
      <div className="mt-6 flex items-start gap-5 reveal-in">
        <span className="size-14 shrink-0 grid place-items-center rounded-2xl hero-wash text-white drop-glow"><Icon className="size-7" aria-hidden /></span>
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">{t(`tools.${tool.id}.name`)}</h1>
          <p className="mt-2 text-lg text-ink/80 dark:text-white/75">{t(`tools.${tool.id}.desc`)}</p>
        </div>
      </div>
      {tool.runner === "scan" ? <ScanLoader /> : tool.runner === "sign" ? <SignLoader />
        : tool.runner === "pages" ? <PageToolLoader toolId={tool.id as "remove-pages" | "extract-pages"} />
        : tool.runner === "markdown" ? <MarkdownLoader /> : tool.runner === "edit" ? <EditLoader /> : tool.runner === "flow" ? <FlowLoader /> : <ToolRunner toolId={tool.id} maxMb={Number(process.env.MAX_UPLOAD_MB ?? 100)} />}
    </div>
  );
}

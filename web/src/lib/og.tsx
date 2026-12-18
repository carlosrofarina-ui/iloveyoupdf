import { readFile } from "fs/promises";
import { join } from "path";
import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/seo";

export const OG_SIZE = { width: 1200, height: 630 };

/** Locales whose text the built-in OG font draws; the others show the English text instead of empty boxes. */
const LATIN = new Set(["pt-BR", "es", "en", "fr", "de", "it", "nl", "pl", "tr", "id", "ms", "sv", "da", "no", "fi", "cs", "ro", "hu"]);
export const ogLocale = (locale: string) => (LATIN.has(locale) ? locale : "en");

let symbol: Promise<string> | null = null;
const brandSymbol = () =>
  (symbol ??= readFile(join(process.cwd(), "public", "brand-symbol.png")).then((b) => `data:image/png;base64,${b.toString("base64")}`).catch(() => ""));

/** 1200×630 card: brand symbol and name, a big title and a tagline, on the brand gradient. */
export async function ogImage(title: string, tagline: string) {
  const src = await brandSymbol();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, color: "white", background: "linear-gradient(135deg, #FF6B5B 0%, #FF2D46 55%, #1B2539 100%)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          {src ? <img src={src} width={96} height={96} style={{ borderRadius: 24, background: "white" }} /> : null}
          <span style={{ fontSize: 48, fontWeight: 800 }}>{SITE_NAME}</span>
        </div>
        <div style={{ display: "flex", fontSize: title.length > 28 ? 76 : 96, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2 }}>{title}</div>
        <div style={{ display: "flex", fontSize: 36, color: "#FFE3E7" }}>{tagline}</div>
      </div>
    ),
    OG_SIZE,
  );
}

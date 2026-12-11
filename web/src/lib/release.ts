export const RELEASES_URL = "https://github.com/carlosrofarina-ui/iloveyoupdf/releases";

type Release = { tag_name: string; draft: boolean; assets: { name: string; browser_download_url: string }[] };

/** Picks the newest Android release that ships an APK (pre-releases included). The API lists newest first. */
export function pickApk(releases: Release[]): { url: string; tag: string } | null {
  for (const r of releases) {
    if (r.draft || !/android/i.test(r.tag_name)) continue;
    const apk = r.assets.find((a) => a.name.toLowerCase().endsWith(".apk"));
    if (apk) return { url: apk.browser_download_url, tag: r.tag_name };
  }
  return null;
}

export async function latestApk(): Promise<{ url: string; tag: string | null }> {
  try {
    const res = await fetch("https://api.github.com/repos/carlosrofarina-ui/iloveyoupdf/releases?per_page=10", {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const hit = pickApk(await res.json());
      if (hit) return hit;
    }
  } catch { /* offline build or rate limit: fall back to the releases page */ }
  return { url: RELEASES_URL, tag: null };
}

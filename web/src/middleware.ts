import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { markNoindex } from "./lib/seo";

const intl = createMiddleware(routing);

/** Locale routing, plus `X-Robots-Tag: noindex` while the site is reached by IP instead of its domain. */
export default function middleware(req: NextRequest) {
  return markNoindex(intl(req), req.headers);
}

export const config = { matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"] };

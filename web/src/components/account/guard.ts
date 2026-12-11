import { notFound, redirect } from "next/navigation";
import { currentUserId } from "@/auth";
import { accountsEnabled } from "@/lib/db";

/** Account pages: 404 when accounts are off, login redirect when signed out. */
export async function requireUser(locale: string, path: string): Promise<string> {
  if (!accountsEnabled()) notFound();
  const uid = await currentUserId();
  if (!uid) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}${path}`)}`);
  return uid;
}

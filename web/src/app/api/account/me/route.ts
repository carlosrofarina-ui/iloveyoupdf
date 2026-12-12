import { auth, googleEnabled } from "@/auth";
import { accountsEnabled } from "@/lib/db";
import { userById } from "@/lib/account/email";
import { connected, drivePickerEnabled, enabledProviders } from "@/lib/account/cloud";
import { smtpEnabled } from "@/lib/mail/mailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const off = { enabled: false, google: false, mail: false, user: null, cloud: { enabled: [], connected: [], drivePicker: false } };

/** What the UI needs: accounts on, Google sign-in on, e-mail on, who is signed in (verified?), Drive/Dropbox state. */
export async function GET() {
  if (!accountsEnabled()) return Response.json(off);
  const s = await auth();
  const uid = s?.user?.id;
  const [row, linked] = uid ? await Promise.all([userById(uid).catch(() => null), connected(uid).catch(() => [])]) : [null, []];
  const user = uid && row ? { id: uid, name: row.name ?? null, email: row.email, verified: Boolean(row.emailVerified) } : null;
  return Response.json(
    { enabled: true, google: googleEnabled(), mail: smtpEnabled(), user, cloud: { enabled: enabledProviders(), connected: linked, drivePicker: drivePickerEnabled() } },
    { headers: { "cache-control": "no-store" } },
  );
}

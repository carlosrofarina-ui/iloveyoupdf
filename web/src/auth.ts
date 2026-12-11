import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accountsEnabled, db, schema } from "@/lib/db";
import { checkCredentials } from "@/lib/account/users";
import { clientIp, ipLimiter, loginLimiter, normEmail } from "@/lib/account/security";

/** Google sign-in only appears when both credentials are set in .env. */
export const googleEnabled = () => Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

function config(): NextAuthConfig {
  return {
    // Without AUTH_URL behind a proxy, trust X-Forwarded-Host; cookies become __Secure-/ Secure when the URL is https.
    trustHost: true,
    session: { strategy: "jwt", maxAge: 30 * 24 * 3600 },
    adapter: accountsEnabled() ? DrizzleAdapter(db(), { usersTable: schema.users, accountsTable: schema.accounts }) : undefined,
    providers: [
      Credentials({
        credentials: { email: {}, password: {} },
        async authorize(creds, req) {
          if (!accountsEnabled()) return null;
          const email = typeof creds?.email === "string" ? normEmail(creds.email) : "";
          const password = typeof creds?.password === "string" ? creds.password : "";
          if (!email || !password) return null;
          const ip = clientIp(req);
          // rate limit: too many tries → same answer as a wrong password
          if (!ipLimiter.hit(ip) || !loginLimiter.hit(`${ip}|${email}`)) return null;
          const user = await checkCredentials(email, password);
          if (user) loginLimiter.reset(`${ip}|${email}`);
          return user;
        },
      }),
      ...(googleEnabled() ? [Google({ allowDangerousEmailAccountLinking: false })] : []),
    ],
    pages: { signIn: "/login" },
    callbacks: {
      jwt({ token, user }) {
        if (user?.id) token.uid = user.id;
        return token;
      },
      session({ session, token }) {
        if (token.uid && session.user) session.user.id = token.uid as string;
        return session;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => config());

/** The signed-in user's id, or null. */
export async function currentUserId(): Promise<string | null> {
  if (!accountsEnabled()) return null;
  const s = await auth();
  return s?.user?.id ?? null;
}

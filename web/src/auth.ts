import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accountsEnabled, db, schema } from "@/lib/db";
import { checkCredentials } from "@/lib/account/users";
import { clientIp, emailLoginLimiter, ipLimiter, loginLimiter, normEmail } from "@/lib/account/security";
import { googleEnabled, googleSignIn, markVerified } from "@/lib/account/google";
import { sessionStillValid } from "@/lib/account/email";

export { googleEnabled };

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
          if (!ipLimiter.hit(ip) || !loginLimiter.hit(`${ip}|${email}`) || !emailLoginLimiter.hit(email)) return null;
          const user = await checkCredentials(email, password);
          if (user) { loginLimiter.reset(`${ip}|${email}`); emailLoginLimiter.reset(email); }
          return user;
        },
      }),
      // Linking to an existing account by e-mail is safe here because googleSignIn() only lets
      // Google e-mails that Google itself verified through (and drops a password nobody proved).
      ...(googleEnabled() ? [Google({ allowDangerousEmailAccountLinking: true })] : []),
    ],
    pages: { signIn: "/login" },
    events: {
      // a Google account only gets here with a verified e-mail (see googleSignIn)
      async linkAccount({ user, account }) {
        if (account.provider === "google" && user.id) await markVerified(user.id);
      },
    },
    callbacks: {
      async signIn({ account, profile }) {
        if (account?.provider !== "google") return true;
        return accountsEnabled() ? googleSignIn(profile) : false;
      },
      async jwt({ token, user }) {
        if (user?.id) {
          token.uid = user.id;
          return token;
        }
        // deleted account or password reset since this session was issued → signed out
        if (typeof token.uid === "string" && accountsEnabled() && !(await sessionStillValid(token.uid, token.iat))) return null;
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

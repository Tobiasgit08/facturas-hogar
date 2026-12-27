import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { getToken } from "next-auth/jwt";
import type { NextRequest } from "next/server";

declare module "next-auth" {
  interface Session {
    error?: "RefreshTokenError";
    hasGmailAccess?: boolean;
  }
}

interface ExtendedToken {
  accessToken?: string;
  refreshToken?: string;
  accessTokenExpires?: number;
  error?: "RefreshTokenError";
  [key: string]: unknown;
}

function getAllowedEmails(): string[] {
  const raw = process.env.ALLOWED_EMAILS ?? "";
  return raw
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

async function refreshGoogleAccessToken(
  token: ExtendedToken
): Promise<ExtendedToken> {
  if (!token.refreshToken) {
    return { ...token, error: "RefreshTokenError" };
  }

  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID ?? "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        grant_type: "refresh_token",
        refresh_token: token.refreshToken,
      }),
    });

    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
      error?: string;
    };

    if (!response.ok || !data.access_token) {
      return { ...token, error: "RefreshTokenError" };
    }

    return {
      ...token,
      accessToken: data.access_token,
      accessTokenExpires: Date.now() + (data.expires_in ?? 3600) * 1000,
      refreshToken: data.refresh_token ?? token.refreshToken,
      error: undefined,
    };
  } catch {
    return { ...token, error: "RefreshTokenError" };
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          prompt: "consent",
          access_type: "offline",
          response_type: "code",
          scope:
            "openid email profile https://www.googleapis.com/auth/gmail.readonly",
        },
      },
    }),
  ],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async signIn({ user }) {
      const allowed = getAllowedEmails();
      const email = user.email?.trim().toLowerCase();

      if (!email || allowed.length === 0) {
        return "/login?error=AccessDenied";
      }

      if (!allowed.includes(email)) {
        return "/login?error=AccessDenied";
      }

      return true;
    },

    async jwt({ token, account }) {
      const ext = token as ExtendedToken;

      if (account) {
        return {
          ...ext,
          accessToken: account.access_token,
          refreshToken: account.refresh_token ?? ext.refreshToken,
          accessTokenExpires: account.expires_at
            ? account.expires_at * 1000
            : Date.now() + 3600 * 1000,
          error: undefined,
        };
      }

      if (ext.accessTokenExpires && Date.now() < ext.accessTokenExpires - 60_000) {
        return ext;
      }

      return refreshGoogleAccessToken(ext);
    },

    async session({ session, token }) {
      const ext = token as ExtendedToken;
      session.error = ext.error;
      session.hasGmailAccess = Boolean(ext.accessToken) && !ext.error;
      return session;
    },
  },
});

export async function getServerGmailAccessToken(
  req: NextRequest
): Promise<{ accessToken: string | null; error?: string }> {
  const hasSecureCookie = req.cookies.has("__Secure-authjs.session-token");
  const isHttps =
    hasSecureCookie ||
    req.nextUrl.protocol === "https:" ||
    req.headers.get("x-forwarded-proto") === "https";

  let token = (await getToken({
    req,
    secret: process.env.AUTH_SECRET,
    secureCookie: isHttps,
  })) as ExtendedToken | null;

  if (!token && isHttps) {
    token = (await getToken({
      req,
      secret: process.env.AUTH_SECRET,
      secureCookie: false,
    })) as ExtendedToken | null;
  }

  if (!token) {
    return { accessToken: null, error: "NotAuthenticated" };
  }

  if (
    !token.accessToken ||
    (token.accessTokenExpires && Date.now() >= token.accessTokenExpires - 60_000)
  ) {
    token = await refreshGoogleAccessToken(token);
  }

  if (token.error || !token.accessToken) {
    return { accessToken: null, error: token.error ?? "RefreshTokenError" };
  }

  return { accessToken: token.accessToken };
}

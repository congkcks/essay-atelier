import { timed } from "../performance";
import { randomBytes, createHash } from "node:crypto";
import type { Request, Response } from "express";
import { loadConfig } from "../config/env";

export function googleConfig() {
  const client_id = process.env.GOOGLE_CLIENT_ID?.trim();
  const client_secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirect_uri = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (!client_id || !client_secret || !redirect_uri) return null;
  return { client_id, client_secret, redirect_uri };
}

const cookie = "easywrite_google";
const path = "/api/auth/google/callback";

export function startGoogle(config: NonNullable<ReturnType<typeof googleConfig>>, res: Response) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  res.set("Cache-Control", "no-store");
  res.cookie(cookie, state + "." + verifier, {
    httpOnly: true,
    secure: loadConfig().cookieSecure,
    sameSite: "lax",
    path,
    maxAge: 600000,
  });
  const params = new URLSearchParams({
    client_id: config.client_id,
    redirect_uri: config.redirect_uri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return res.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params);
}

export async function finishGoogle(req: Request, res: Response) {
  const config = googleConfig();
  res.clearCookie(cookie, { path });
  const [state, code_verifier] = String(req.cookies?.[cookie] ?? "").split(".");
  const { code } = req.query;
  if (
    !config ||
    !state ||
    !code_verifier ||
    state !== req.query.state ||
    typeof code !== "string" ||
    !code
  )
    throw new Error("Invalid Google callback");
  const token = await timed("google_token", () =>
    fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        ...config,
        code,
        code_verifier,
        grant_type: "authorization_code",
      }),
    }),
  );
  if (!token.ok) throw new Error("Google token exchange failed");
  const { access_token } = (await token.json()) as Record<string, unknown>;
  if (!access_token || typeof access_token !== "string") throw new Error("Missing token");
  const info = await timed("google_identity", () =>
    fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + access_token },
      signal: AbortSignal.timeout(10000),
    }),
  );
  if (!info.ok) throw new Error("Google profile unavailable");
  const { sub, email, email_verified, name } = (await info.json()) as Record<string, unknown>;
  if (
    typeof sub !== "string" ||
    !sub ||
    email_verified !== true ||
    typeof email !== "string" ||
    !email.includes("@")
  )
    throw new Error("Unverified Google identity");
  return { sub, email, name: typeof name === "string" ? name : undefined };
}

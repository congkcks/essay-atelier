import "dotenv/config";
import crypto from "node:crypto";
import postgres from "postgres";
import { loadConfig } from "../config/env";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function main() {
  const cfg = loadConfig();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD?.trim();
  const displayName = process.env.ADMIN_NAME?.trim() || "Margin Admin";

  if (!cfg.databaseUrl || !email || !password) {
    console.error("Usage: set DATABASE_URL, ADMIN_EMAIL, and ADMIN_PASSWORD in environment.");
    process.exit(1);
  }

  const useSsl =
    cfg.dbSsl ||
    cfg.databaseUrl.includes("sslmode=require") ||
    cfg.databaseUrl.includes("neon.tech") ||
    cfg.databaseUrl.includes("supabase");

  const sql = postgres(cfg.databaseUrl, {
    max: 1,
    ssl: useSsl ? "require" : false,
    prepare: false,
  });
  try {
    const passwordHash = hashPassword(password);
    await sql`
      INSERT INTO public.users (email, password_hash, display_name, role, cefr_level, target_band, daily_ai_quota)
      VALUES (${email}, ${passwordHash}, ${displayName}, 'admin', 'C1', 8.0, 200)
      ON CONFLICT (email) DO UPDATE SET
        role = 'admin',
        password_hash = EXCLUDED.password_hash,
        updated_at = now()
    `;
    console.log(`Admin account ensured for ${email}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error("Seed admin failed:", err);
  process.exit(1);
});

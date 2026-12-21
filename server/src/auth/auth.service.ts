import { timed, syncStep, step } from "../performance";
import crypto from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import jwt from "jsonwebtoken";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { sessions, users } from "../db/schema";
import { hashPassword, verifyPassword } from "./password.util";

export interface AuthUserPayload {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
}

export interface SafeUserDto {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
  cefrLevel: string;
  targetBand: number;
  dailyWordGoal: number;
  dailyAiQuota: number;
  createdAt: string;
}

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private sessionsTableVerified = false;
  private sessionTableCheck?: Promise<void>;

  constructor(private readonly dbService: DatabaseService) {}

  private getJwtSecret(): string {
    const cfg = loadConfig();
    if (!cfg.jwtSecret) {
      throw new Error("JWT_SECRET is required in production.");
    }
    return cfg.jwtSecret;
  }

  private async ensureSessionsTable() {
    if (!this.dbService.isConfigured || this.sessionsTableVerified) return;
    // Only the table readiness check is shared. Each login creates its own session.
    return (this.sessionTableCheck ??= this.verifySessionsTable().finally(() => {
      this.sessionTableCheck = undefined;
    }));
  }

  private async verifySessionsTable() {
    try {
      const check = await this.dbService.db.execute(
        sql`SELECT to_regclass('public.sessions') IS NOT NULL AS exists`,
      );
      const exists = Boolean((check[0] as { exists?: boolean } | undefined)?.exists);
      if (!exists) {
        await this.dbService.db.execute(sql`
          CREATE TABLE IF NOT EXISTS public.sessions (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
            refresh_token_hash text NOT NULL,
            user_agent text,
            expires_at timestamptz NOT NULL,
            revoked_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            last_used_at timestamptz NOT NULL DEFAULT now()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS sessions_refresh_hash_uidx ON public.sessions (refresh_token_hash);
          CREATE INDEX IF NOT EXISTS sessions_user_revoked_idx ON public.sessions (user_id, revoked_at);
        `);
      }
      this.sessionsTableVerified = true;
    } catch {
      step("sessions_check_failed", performance.now(), false);
      this.logger.warn("Failed to verify sessions table");
    }
  }

  signToken(user: AuthUserPayload): string {
    const cfg = loadConfig();
    return jwt.sign(
      {
        sub: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        typ: "access",
      },
      this.getJwtSecret(),
      { expiresIn: cfg.jwtExpiresIn as jwt.SignOptions["expiresIn"] },
    );
  }

  async verifyToken(token: string): Promise<AuthUserPayload | null> {
    try {
      const decoded = jwt.verify(token, this.getJwtSecret()) as jwt.JwtPayload;
      if (!decoded?.sub || typeof decoded["email"] !== "string") return null;
      return {
        id: String(decoded.sub),
        email: decoded["email"],
        displayName: String(decoded["displayName"] ?? ""),
        role: decoded["role"] === "admin" ? "admin" : "user",
      };
    } catch {
      return null;
    }
  }

  toSafeDto(row: typeof users.$inferSelect): SafeUserDto {
    return {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role === "admin" ? "admin" : "user",
      cefrLevel: row.cefrLevel,
      targetBand: Number(row.targetBand),
      dailyWordGoal: row.dailyWordGoal,
      dailyAiQuota: row.dailyAiQuota,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async createSessionForUser(
    user: AuthUserPayload,
    userAgent?: string,
  ): Promise<AuthTokenPair> {
    await timed("sessions_ready", () => this.ensureSessionsTable());
    const cfg = loadConfig();
    const rawRefreshToken = crypto.randomBytes(48).toString("hex");
    const refreshTokenHash = sha256Hex(rawRefreshToken);
    const expiresAt = new Date(Date.now() + cfg.jwtRefreshTtlDays * 24 * 60 * 60 * 1000);

    const [created] = await timed("session_insert", () =>
      this.dbService.db
        .insert(sessions)
        .values({
          userId: user.id,
          refreshTokenHash,
          userAgent: userAgent ? userAgent.slice(0, 220) : null,
          expiresAt,
        })
        .returning({ id: sessions.id }),
    );

    return {
      accessToken: syncStep("jwt_sign", () => this.signToken(user)),
      refreshToken: rawRefreshToken,
      sessionId: created?.id ?? "",
    };
  }

  async register(
    input: {
      email: string;
      password: string;
      displayName: string;
      cefrLevel?: string;
      targetBand?: number;
    },
    userAgent?: string,
  ) {
    if (!this.dbService.isConfigured) {
      throw new ServiceUnavailableException("Chưa cấu hình DATABASE_URL để đăng ký tài khoản.");
    }

    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!email || !email.includes("@")) {
      throw new BadRequestException("Email không hợp lệ.");
    }
    if (!input.password || input.password.length < 8) {
      throw new BadRequestException("Mật khẩu phải có ít nhất 8 ký tự.");
    }
    if (!displayName || displayName.length < 2) {
      throw new BadRequestException("Tên hiển thị phải có ít nhất 2 ký tự.");
    }

    const existing = await this.dbService.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException("Email này đã được đăng ký.");
    }

    const cfg = loadConfig();
    const cefr = ["A1", "A2", "B1", "B2", "C1", "C2"].includes(input.cefrLevel ?? "")
      ? input.cefrLevel!
      : "B1";
    const targetBand =
      input.targetBand && input.targetBand >= 4 && input.targetBand <= 9
        ? input.targetBand.toFixed(1)
        : "6.5";

    const [created] = await timed("db_register", () =>
      this.dbService.db
        .insert(users)
        .values({
          email,
          passwordHash: hashPassword(input.password),
          displayName,
          role: "user",
          cefrLevel: cefr,
          targetBand,
          dailyAiQuota: cfg.defaultDailyAiQuota,
        })
        .returning(),
    );

    if (!created) throw new Error("Failed to create user");
    const payload: AuthUserPayload = {
      id: created.id,
      email: created.email,
      displayName: created.displayName,
      role: "user",
    };
    const tokens = await this.createSessionForUser(payload, userAgent);
    return {
      user: this.toSafeDto(created),
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async loginGoogle(profile: { sub: string; email: string; name?: string }, userAgent?: string) {
    const email = profile.email.trim().toLowerCase();
    // Tagged non-password credential. Never merge local and federated accounts by email.
    const credential = "google$" + sha256Hex(profile.sub);
    const db = this.dbService.db;
    const lookup = () =>
      timed("db_user_lookup", () => db.select().from(users).where(eq(users.email, email)).limit(1));
    let [user] = await lookup();
    if (!user) {
      const [inserted] = await timed("db_user_insert", () =>
        db
          .insert(users)
          .values({
            email,
            passwordHash: credential,
            displayName: profile.name?.trim().slice(0, 100) || email.split("@")[0],
            dailyAiQuota: loadConfig().defaultDailyAiQuota,
            role: "user",
          })
          .onConflictDoNothing({ target: users.email })
          .returning(),
      );
      user = inserted ?? (await lookup())[0];
    }
    syncStep("subject_verify", () => {
      if (!user?.isActive || user.passwordHash !== credential) throw new UnauthorizedException();
    });
    return timed("db_session", () => this.createSessionForUser(this.toSafeDto(user), userAgent));
  }

  async login(emailRaw: string, password: string, userAgent?: string) {
    if (!this.dbService.isConfigured) {
      throw new ServiceUnavailableException("Chưa cấu hình DATABASE_URL để đăng nhập.");
    }

    const email = emailRaw.trim().toLowerCase();
    const [found] = await this.dbService.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!found || !verifyPassword(password, found.passwordHash)) {
      throw new UnauthorizedException("Email hoặc mật khẩu không chính xác.");
    }
    if (!found.isActive) {
      throw new UnauthorizedException("Tài khoản đã bị tạm khóa.");
    }

    const payload: AuthUserPayload = {
      id: found.id,
      email: found.email,
      displayName: found.displayName,
      role: found.role === "admin" ? "admin" : "user",
    };
    const tokens = await this.createSessionForUser(payload, userAgent);
    return {
      user: this.toSafeDto(found),
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async refreshSession(rawRefreshToken: string, userAgent?: string) {
    if (!this.dbService.isConfigured) {
      throw new ServiceUnavailableException("Chưa cấu hình DATABASE_URL.");
    }
    if (!rawRefreshToken) {
      throw new UnauthorizedException("Thiếu refresh token.");
    }

    await this.ensureSessionsTable();
    const hash = sha256Hex(rawRefreshToken);

    const [sessionRow] = await timed("refresh_lookup", () =>
      this.dbService.db.select().from(sessions).where(eq(sessions.refreshTokenHash, hash)).limit(1),
    );

    if (!sessionRow) {
      throw new UnauthorizedException("Phiên đăng nhập không tồn tại hoặc đã hết hạn.");
    }

    // Reuse detection: if a revoked refresh token is presented again, revoke all sessions for user
    if (sessionRow.revokedAt) {
      await this.revokeAllUserSessions(sessionRow.userId);
      throw new UnauthorizedException("Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.");
    }

    if (sessionRow.expiresAt.getTime() <= Date.now()) {
      await this.dbService.db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.id, sessionRow.id));
      throw new UnauthorizedException("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }

    const [userRow] = await timed("refresh_user", () =>
      this.dbService.db.select().from(users).where(eq(users.id, sessionRow.userId)).limit(1),
    );

    if (!userRow || !userRow.isActive) {
      throw new UnauthorizedException("Tài khoản không còn hoạt động.");
    }

    // Rotate refresh token atomically inside the same session row
    const cfg = loadConfig();
    const nextRefreshToken = crypto.randomBytes(48).toString("hex");
    const nextHash = sha256Hex(nextRefreshToken);
    const nextExpiry = new Date(Date.now() + cfg.jwtRefreshTtlDays * 24 * 60 * 60 * 1000);

    await timed("refresh_rotate", () =>
      this.dbService.db
        .update(sessions)
        .set({
          refreshTokenHash: nextHash,
          userAgent: userAgent ? userAgent.slice(0, 220) : sessionRow.userAgent,
          expiresAt: nextExpiry,
          lastUsedAt: new Date(),
        })
        .where(eq(sessions.id, sessionRow.id)),
    );

    const payload: AuthUserPayload = {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.displayName,
      role: userRow.role === "admin" ? "admin" : "user",
    };

    return {
      user: this.toSafeDto(userRow),
      token: this.signToken(payload),
      refreshToken: nextRefreshToken,
    };
  }

  async revokeRefreshToken(rawRefreshToken: string) {
    if (!this.dbService.isConfigured || !rawRefreshToken) return;
    await this.ensureSessionsTable();
    const hash = sha256Hex(rawRefreshToken);
    await this.dbService.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.refreshTokenHash, hash), isNull(sessions.revokedAt)));
  }

  async revokeAllUserSessions(userId: string) {
    if (!this.dbService.isConfigured) return;
    await this.ensureSessionsTable();
    await this.dbService.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  async listUserSessions(userId: string) {
    if (!this.dbService.isConfigured) return { items: [] };
    await this.ensureSessionsTable();
    const rows = await this.dbService.db
      .select({
        id: sessions.id,
        userAgent: sessions.userAgent,
        createdAt: sessions.createdAt,
        lastUsedAt: sessions.lastUsedAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
      .orderBy(desc(sessions.lastUsedAt))
      .limit(20);

    return { items: rows };
  }

  async revokeSessionById(userId: string, sessionId: string) {
    if (!this.dbService.isConfigured) return { ok: true };
    await this.ensureSessionsTable();
    const [row] = await this.dbService.db
      .select({ id: sessions.id, userId: sessions.userId })
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .limit(1);

    if (!row) throw new NotFoundException("Không tìm thấy phiên đăng nhập.");
    if (row.userId !== userId) throw new ForbiddenException("Không có quyền thu hồi phiên này.");

    await this.dbService.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, sessionId));
    return { ok: true };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    userAgent?: string,
  ) {
    if (!this.dbService.isConfigured) {
      throw new ServiceUnavailableException("Chưa cấu hình DATABASE_URL.");
    }
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException("Mật khẩu mới phải có ít nhất 8 ký tự.");
    }

    const [found] = await this.dbService.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!found || !verifyPassword(currentPassword, found.passwordHash)) {
      throw new UnauthorizedException("Mật khẩu hiện tại không chính xác.");
    }

    await this.dbService.db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    // Revoke all old sessions after password change and issue a fresh session
    await this.revokeAllUserSessions(userId);
    const payload: AuthUserPayload = {
      id: found.id,
      email: found.email,
      displayName: found.displayName,
      role: found.role === "admin" ? "admin" : "user",
    };
    const tokens = await this.createSessionForUser(payload, userAgent);
    return {
      ok: true,
      user: this.toSafeDto(found),
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async getById(userId: string): Promise<SafeUserDto | null> {
    if (!this.dbService.isConfigured) {
      return null;
    }

    const [found] = await this.dbService.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!found || !found.isActive) return null;
    return this.toSafeDto(found);
  }
}

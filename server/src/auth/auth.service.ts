import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { eq } from "drizzle-orm";
import jwt from "jsonwebtoken";
import { DatabaseService } from "../db/database.service";
import { users } from "../db/schema";
import { loadConfig } from "../config/env";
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

@Injectable()
export class AuthService {
  constructor(private readonly dbService: DatabaseService) {}

  private getJwtSecret(): string {
    const cfg = loadConfig();
    if (!cfg.jwtSecret) {
      throw new Error("JWT_SECRET is required in production.");
    }
    return cfg.jwtSecret;
  }

  signToken(user: AuthUserPayload): string {
    const cfg = loadConfig();
    return jwt.sign(
      {
        sub: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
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

  async register(input: {
    email: string;
    password: string;
    displayName: string;
    cefrLevel?: string;
    targetBand?: number;
  }) {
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

    const [created] = await this.dbService.db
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
      .returning();

    if (!created) throw new Error("Failed to create user");
    const payload: AuthUserPayload = {
      id: created.id,
      email: created.email,
      displayName: created.displayName,
      role: "user",
    };
    return { user: this.toSafeDto(created), token: this.signToken(payload) };
  }

  async login(emailRaw: string, password: string) {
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
    return { user: this.toSafeDto(found), token: this.signToken(payload) };
  }

  async getById(userId: string): Promise<SafeUserDto | null> {
    const [found] = await this.dbService.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!found || !found.isActive) return null;
    return this.toSafeDto(found);
  }
}

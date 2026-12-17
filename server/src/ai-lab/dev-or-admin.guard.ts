import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { AuthService } from "../auth/auth.service";
import type { AuthenticatedRequest } from "../auth/auth.guard";
import { loadConfig } from "../config/env";

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies?.["margin_token"]) {
    return cookies["margin_token"];
  }
  return null;
}

/**
 * Restricts AI testing endpoints to local development (when AI_TEST_PAGE_ENABLED=true)
 * or authenticated admins in production. Never exposes testing endpoints to arbitrary users.
 */
@Injectable()
export class DevOrAdminGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const cfg = loadConfig();
    if (!cfg.aiTestPageEnabled) {
      throw new ForbiddenException("Tính năng kiểm thử AI đang bị tắt.");
    }

    if (cfg.nodeEnv !== "production") {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractToken(req);
    if (!token) {
      throw new UnauthorizedException("Vui lòng đăng nhập tài khoản quản trị.");
    }
    const payload = await this.authService.verifyToken(token);
    if (!payload) {
      throw new UnauthorizedException("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
    }
    if (payload.role !== "admin") {
      throw new ForbiddenException("Chỉ quản trị viên mới được truy cập khu vực kiểm thử AI.");
    }
    req.user = payload;
    return true;
  }
}

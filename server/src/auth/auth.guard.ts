import { timed } from "../performance";
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { AuthService, type AuthUserPayload } from "./auth.service";

export interface AuthenticatedRequest extends Request {
  user?: AuthUserPayload;
}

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

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractToken(req);
    if (!token) {
      throw new UnauthorizedException("Vui lòng đăng nhập để tiếp tục.");
    }
    const payload = await timed("jwt_verify", () => this.authService.verifyToken(token));
    if (!payload) {
      throw new UnauthorizedException("Phiên đăng nhập đã hết hạn hoặc không hợp lệ.");
    }
    req.user = payload;
    return true;
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractToken(req);
    if (token) {
      const payload = await timed("jwt_verify", () => this.authService.verifyToken(token));
      if (payload) req.user = payload;
    }
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.user) {
      throw new UnauthorizedException("Vui lòng đăng nhập.");
    }
    if (req.user.role !== "admin") {
      throw new ForbiddenException("Bạn không có quyền quản trị.");
    }
    return true;
  }
}

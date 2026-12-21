import { timed, syncStep, failedRedirect } from "../performance";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { IsEmail, IsNumber, IsOptional, IsString, Max, Min, MinLength } from "class-validator";
import type { Request, Response } from "express";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { JwtAuthGuard, OptionalAuthGuard, type AuthenticatedRequest } from "./auth.guard";
import { AuthService } from "./auth.service";
import { googleConfig, startGoogle, finishGoogle } from "./google";

class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  @MinLength(2)
  displayName!: string;

  @IsOptional()
  @IsString()
  cefrLevel?: string;

  @IsOptional()
  @IsNumber()
  @Min(4)
  @Max(9)
  targetBand?: number;
}

class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  newPassword!: string;
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly dbService: DatabaseService,
  ) {}

  private setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
    const cfg = loadConfig();
    res.cookie("margin_token", accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: cfg.cookieSecure,
      maxAge: 60 * 60 * 1000, // 1h cookie lifetime; JWT itself enforces 15m
      path: "/",
    });
    res.cookie("margin_refresh", refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: cfg.cookieSecure,
      maxAge: cfg.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
      path: "/api/auth",
    });
  }

  private clearAuthCookies(res: Response) {
    const cfg = loadConfig();
    const baseOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: cfg.cookieSecure,
    };
    res.clearCookie("margin_token", { ...baseOpts, path: "/" });
    res.clearCookie("margin_refresh", { ...baseOpts, path: "/api/auth" });
  }

  @Get("config")
  getPublicConfig() {
    return {
      authMode: "nestjs_jwt_refresh",
      databaseConfigured: this.dbService.isConfigured,
      googleEnabled: this.dbService.isConfigured && !!googleConfig() && !!loadConfig().jwtSecret,
    };
  }

  @Get("google")
  google(@Res() res: Response) {
    const config = syncStep("oauth_config", googleConfig);
    if (!config || !this.dbService.isConfigured || !loadConfig().jwtSecret) {
      failedRedirect();
      return res.redirect("/auth?googleError=1");
    }
    return startGoogle(config, res);
  }

  @Get("google/callback")
  async googleCallback(@Req() req: Request, @Res() res: Response) {
    res.set("Cache-Control", "no-store");
    try {
      const profile = await finishGoogle(req, res);
      const tokens = await this.authService.loginGoogle(profile, req.get("user-agent"));
      syncStep("auth_cookies", () =>
        this.setAuthCookies(res, tokens.accessToken, tokens.refreshToken),
      );
      return res.redirect("/dashboard");
    } catch {
      failedRedirect();
      return res.redirect("/auth?googleError=1");
    }
  }

  @Post("register")
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ua = req.headers["user-agent"];
    const result = await this.authService.register(body, typeof ua === "string" ? ua : undefined);
    this.setAuthCookies(res, result.token, result.refreshToken);
    return { user: result.user };
  }

  @Post("login")
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ua = req.headers["user-agent"];
    const result = await this.authService.login(
      body.email,
      body.password,
      typeof ua === "string" ? ua : undefined,
    );
    this.setAuthCookies(res, result.token, result.refreshToken);
    return { user: result.user };
  }

  @Post("refresh")
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    const rawRefresh = cookies?.["margin_refresh"] ?? "";
    const ua = req.headers["user-agent"];
    const result = await timed("db_refresh", () =>
      this.authService.refreshSession(rawRefresh, typeof ua === "string" ? ua : undefined),
    );
    this.setAuthCookies(res, result.token, result.refreshToken);
    return { user: result.user };
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    const rawRefresh = cookies?.["margin_refresh"] ?? "";
    await this.authService.revokeRefreshToken(rawRefresh);
    this.clearAuthCookies(res);
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post("logout-all")
  @HttpCode(200)
  async logoutAll(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    await this.authService.revokeAllUserSessions(req.user!.id);
    this.clearAuthCookies(res);
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get("sessions")
  listSessions(@Req() req: AuthenticatedRequest) {
    return this.authService.listUserSessions(req.user!.id);
  }

  @UseGuards(JwtAuthGuard)
  @Delete("sessions/:id")
  revokeSession(@Req() req: AuthenticatedRequest, @Param("id") sessionId: string) {
    return this.authService.revokeSessionById(req.user!.id, sessionId);
  }

  @UseGuards(JwtAuthGuard)
  @Post("change-password")
  @HttpCode(200)
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @Body() body: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ua = req.headers["user-agent"];
    const result = await this.authService.changePassword(
      req.user!.id,
      body.currentPassword,
      body.newPassword,
      typeof ua === "string" ? ua : undefined,
    );
    this.setAuthCookies(res, result.token, result.refreshToken);
    return { ok: true, user: result.user };
  }

  @UseGuards(OptionalAuthGuard)
  @Get("me")
  async me(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    if (req.user) {
      const user = await timed("db_profile", () => this.authService.getById(req.user!.id));
      if (user) return { user };
    }

    // Attempt silent refresh using margin_refresh cookie if access token expired/missing
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    const rawRefresh = cookies?.["margin_refresh"];
    if (rawRefresh && this.dbService.isConfigured) {
      try {
        const ua = req.headers["user-agent"];
        const refreshed = await timed("db_refresh", () =>
          this.authService.refreshSession(rawRefresh, typeof ua === "string" ? ua : undefined),
        );
        this.setAuthCookies(res, refreshed.token, refreshed.refreshToken);
        return { user: refreshed.user };
      } catch (error) {
        // A database timeout does not prove the refresh cookie is invalid.
        if (!(error instanceof UnauthorizedException)) throw new ServiceUnavailableException();
        this.clearAuthCookies(res);
      }
    }

    return { user: null };
  }

  @UseGuards(JwtAuthGuard)
  @Get("session")
  async session(@Req() req: AuthenticatedRequest) {
    const user = await this.authService.getById(req.user!.id);
    return { user };
  }
}

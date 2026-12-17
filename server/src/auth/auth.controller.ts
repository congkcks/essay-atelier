import { Body, Controller, Get, Post, Req, Res, UseGuards } from "@nestjs/common";
import { IsEmail, IsNumber, IsOptional, IsString, Max, Min, MinLength } from "class-validator";
import type { Response } from "express";
import { loadConfig } from "../config/env";
import { JwtAuthGuard, OptionalAuthGuard, type AuthenticatedRequest } from "./auth.guard";
import { AuthService } from "./auth.service";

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

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setAuthCookie(res: Response, token: string) {
    const cfg = loadConfig();
    res.cookie("margin_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: cfg.cookieSecure,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });
  }

  @Post("register")
  async register(@Body() body: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.register(body);
    this.setAuthCookie(res, result.token);
    return { user: result.user };
  }

  @Post("login")
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.login(body.email, body.password);
    this.setAuthCookie(res, result.token);
    return { user: result.user };
  }

  @Post("logout")
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie("margin_token", { path: "/" });
    return { ok: true };
  }

  @UseGuards(OptionalAuthGuard)
  @Get("me")
  async me(@Req() req: AuthenticatedRequest) {
    if (!req.user) return { user: null };
    const user = await this.authService.getById(req.user.id);
    return { user };
  }

  @UseGuards(JwtAuthGuard)
  @Get("session")
  async session(@Req() req: AuthenticatedRequest) {
    const user = await this.authService.getById(req.user!.id);
    return { user };
  }
}

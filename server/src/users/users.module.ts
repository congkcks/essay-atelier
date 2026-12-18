import { Body, Controller, Get, Injectable, Optional, Patch, Req, UseGuards } from "@nestjs/common";
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, MinLength } from "class-validator";
import { eq } from "drizzle-orm";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { CacheService } from "../cache/cache.module";
import { DatabaseService } from "../db/database.service";
import { users } from "../db/schema";

class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  displayName?: string;

  @IsOptional()
  @IsIn(["A1", "A2", "B1", "B2", "C1", "C2"])
  cefrLevel?: string;

  @IsOptional()
  @IsNumber()
  @Min(4)
  @Max(9)
  targetBand?: number;

  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(2000)
  dailyWordGoal?: number;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly authService: AuthService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (dto.displayName !== undefined) patch.displayName = dto.displayName.trim();
    if (dto.cefrLevel !== undefined) patch.cefrLevel = dto.cefrLevel;
    if (dto.targetBand !== undefined) patch.targetBand = dto.targetBand.toFixed(1);
    if (dto.dailyWordGoal !== undefined) patch.dailyWordGoal = dto.dailyWordGoal;

    const [updated] = await this.dbService.db
      .update(users)
      .set(patch)
      .where(eq(users.id, userId))
      .returning();

    if (updated && dto.cefrLevel !== undefined) {
      this.cacheService?.setCachedUserCefr(userId, updated.cefrLevel);
    }

    return updated ? this.authService.toSafeDto(updated) : null;
  }
}

@Controller("users")
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
  ) {}

  @Get("me")
  async getMe(@Req() req: AuthenticatedRequest) {
    const user = await this.authService.getById(req.user!.id);
    return { user };
  }

  @Patch("me")
  async updateMe(@Req() req: AuthenticatedRequest, @Body() body: UpdateProfileDto) {
    const user = await this.usersService.updateProfile(req.user!.id, body);
    return { user };
  }
}

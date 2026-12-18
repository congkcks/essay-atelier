import {
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { and, desc, eq, sql } from "drizzle-orm";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { DatabaseService } from "../db/database.service";
import { bookmarks } from "../db/schema";
import { TopicsModule } from "../topics/topics.module";
import { TopicsService } from "../topics/topics.service";

@Injectable()
export class BookmarksService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly topicsService: TopicsService,
  ) {}

  private async ensureBookmarksTable() {
    if (!this.dbService.isConfigured) {
      throw new ServiceUnavailableException(
        "Chưa cấu hình DATABASE_URL để lưu danh sách đề yêu thích.",
      );
    }
    const check = await this.dbService.db.execute(
      sql`SELECT to_regclass('public.bookmarks') IS NOT NULL AS exists`,
    );
    const exists = Boolean((check[0] as { exists?: boolean } | undefined)?.exists);
    if (!exists) {
      await this.dbService.db.execute(sql`
        CREATE TABLE IF NOT EXISTS public.bookmarks (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
          prompt_id text NOT NULL REFERENCES public.writing_prompts(id) ON DELETE CASCADE,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_prompt_uidx ON public.bookmarks (user_id, prompt_id);
      `);
    }
  }

  async list(userId: string) {
    if (!this.dbService.isConfigured) {
      return { items: [] };
    }
    await this.ensureBookmarksTable();
    const rows = await this.dbService.db
      .select({
        promptId: bookmarks.promptId,
        createdAt: bookmarks.createdAt,
      })
      .from(bookmarks)
      .where(eq(bookmarks.userId, userId))
      .orderBy(desc(bookmarks.createdAt))
      .limit(100);
    return { items: rows };
  }

  async add(userId: string, promptId: string) {
    await this.ensureBookmarksTable();
    await this.topicsService.ensurePromptInDb(promptId);
    await this.dbService.db
      .insert(bookmarks)
      .values({ userId, promptId })
      .onConflictDoNothing();
    return { ok: true, promptId, bookmarked: true };
  }

  async remove(userId: string, promptId: string) {
    await this.ensureBookmarksTable();
    await this.dbService.db
      .delete(bookmarks)
      .where(and(eq(bookmarks.userId, userId), eq(bookmarks.promptId, promptId)));
    return { ok: true, promptId, bookmarked: false };
  }
}

@Controller("bookmarks")
@UseGuards(JwtAuthGuard)
export class BookmarksController {
  constructor(private readonly bookmarksService: BookmarksService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.bookmarksService.list(req.user!.id);
  }

  @Post(":promptId")
  add(@Req() req: AuthenticatedRequest, @Param("promptId") promptId: string) {
    return this.bookmarksService.add(req.user!.id, promptId);
  }

  @Delete(":promptId")
  remove(@Req() req: AuthenticatedRequest, @Param("promptId") promptId: string) {
    return this.bookmarksService.remove(req.user!.id, promptId);
  }
}

@Module({
  imports: [TopicsModule],
  controllers: [BookmarksController],
  providers: [BookmarksService],
  exports: [BookmarksService],
})
export class BookmarksModule {}

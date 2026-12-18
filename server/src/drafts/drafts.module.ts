import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Optional,
  Param,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsInt, IsString, MaxLength, Min } from "class-validator";
import { and, desc, eq } from "drizzle-orm";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { LocalDatasetService } from "../dataset/local-dataset.service";
import { DatabaseService } from "../db/database.service";
import { drafts, writingPrompts } from "../db/schema";
import { TopicsModule } from "../topics/topics.module";

class UpsertDraftDto {
  @IsString()
  @MaxLength(30000)
  content!: string;

  @IsInt()
  @Min(0)
  wordCount!: number;

  @IsInt()
  @Min(0)
  durationSeconds!: number;
}

@Injectable()
export class DraftsService {
  constructor(
    private readonly dbService: DatabaseService,
    @Optional() private readonly localDataset?: LocalDatasetService,
  ) {}

  async listUserDrafts(userId: string) {
    if (!this.dbService.isConfigured) return { items: [] };
    const rows = await this.dbService.db
      .select({
        id: drafts.id,
        promptId: drafts.promptId,
        content: drafts.content,
        wordCount: drafts.wordCount,
        durationSeconds: drafts.durationSeconds,
        updatedAt: drafts.updatedAt,
        task: writingPrompts.task,
        topic: writingPrompts.topic,
        questionType: writingPrompts.questionType,
        minWords: writingPrompts.minWords,
        promptText: writingPrompts.prompt,
      })
      .from(drafts)
      .leftJoin(writingPrompts, eq(drafts.promptId, writingPrompts.id))
      .where(eq(drafts.userId, userId))
      .orderBy(desc(drafts.updatedAt))
      .limit(10);

    const nonEmpty = rows.filter((r) => r.content.trim().length > 0);
    const items = await Promise.all(
      nonEmpty.map(async (r) => {
        const local = this.localDataset
          ? await this.localDataset.getTopicById(r.promptId).catch(() => null)
          : null;
        return {
          ...r,
          task: local?.task ?? r.task ?? 2,
          topic: local?.title ?? local?.category ?? r.topic ?? "Free Writing",
          questionType: local?.questionType ?? r.questionType ?? "free",
          minWords: local?.minWords ?? r.minWords ?? 250,
          promptText: local?.prompt ?? r.promptText ?? "",
        };
      }),
    );

    return { items };
  }

  async getDraft(userId: string, promptId: string) {
    if (!this.dbService.isConfigured) return { draft: null };
    const [row] = await this.dbService.db
      .select()
      .from(drafts)
      .where(and(eq(drafts.userId, userId), eq(drafts.promptId, promptId)))
      .limit(1);
    return { draft: row ?? null };
  }

  async upsertDraft(userId: string, promptId: string, dto: UpsertDraftDto) {
    const [row] = await this.dbService.db
      .insert(drafts)
      .values({
        userId,
        promptId,
        content: dto.content,
        wordCount: dto.wordCount,
        durationSeconds: dto.durationSeconds,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [drafts.userId, drafts.promptId],
        set: {
          content: dto.content,
          wordCount: dto.wordCount,
          durationSeconds: dto.durationSeconds,
          updatedAt: new Date(),
        },
      })
      .returning();

    return { draft: row };
  }

  async deleteDraft(userId: string, promptId: string) {
    await this.dbService.db
      .delete(drafts)
      .where(and(eq(drafts.userId, userId), eq(drafts.promptId, promptId)));
    return { ok: true };
  }
}

@Controller("drafts")
@UseGuards(JwtAuthGuard)
export class DraftsController {
  constructor(private readonly draftsService: DraftsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.draftsService.listUserDrafts(req.user!.id);
  }

  @Get(":promptId")
  getOne(@Req() req: AuthenticatedRequest, @Param("promptId") promptId: string) {
    return this.draftsService.getDraft(req.user!.id, promptId);
  }

  @Put(":promptId")
  upsert(
    @Req() req: AuthenticatedRequest,
    @Param("promptId") promptId: string,
    @Body() body: UpsertDraftDto,
  ) {
    return this.draftsService.upsertDraft(req.user!.id, promptId, body);
  }

  @Delete(":promptId")
  remove(@Req() req: AuthenticatedRequest, @Param("promptId") promptId: string) {
    return this.draftsService.deleteDraft(req.user!.id, promptId);
  }
}

@Module({
  imports: [TopicsModule],
  controllers: [DraftsController],
  providers: [DraftsService],
  exports: [DraftsService],
})
export class DraftsModule {}

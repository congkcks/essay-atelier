import { Module } from "@nestjs/common";
import { AdminModule } from "./admin/admin.module";
import { AiModule } from "./ai/ai.module";
import { AiLabModule } from "./ai-lab/ai-lab.module";
import { AiProviderModule } from "./ai-provider/ai-provider.module";
import { AuthModule } from "./auth/auth.module";
import { BookmarksModule } from "./bookmarks/bookmarks.module";
import { CacheModule } from "./cache/cache.module";
import { DatabaseModule } from "./db/database.module";
import { DatasetModule } from "./dataset/dataset.module";
import { DraftsModule } from "./drafts/drafts.module";
import { GradingModule } from "./grading/grading.module";
import { HealthModule } from "./health/health.module";
import { JobsModule } from "./jobs/jobs.module";
import { QuotaModule } from "./quota/quota.module";
import { RecommendationsModule } from "./recommendations/recommendations.module";
import { StatisticsModule } from "./statistics/statistics.module";
import { SubmissionsModule } from "./submissions/submissions.module";
import { TopicsModule } from "./topics/topics.module";
import { UsersModule } from "./users";
import { WritingModule } from "./writing/writing.module";

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    BookmarksModule,
    UsersModule,
    TopicsModule,
    DatasetModule,
    DraftsModule,
    WritingModule,
    AiProviderModule,
    AiModule,
    AiLabModule,
    CacheModule,
    QuotaModule,
    JobsModule,
    SubmissionsModule,
    GradingModule,
    StatisticsModule,
    RecommendationsModule,
    AdminModule,
    HealthModule,
  ],
})
export class AppModule {}

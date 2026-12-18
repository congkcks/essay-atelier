import { Module } from "@nestjs/common";
import { DevOrAdminGuard } from "../ai-lab/dev-or-admin.guard";
import { AuthModule } from "../auth/auth.module";
import { DatasetModule } from "../dataset/dataset.module";
import { QuotaModule } from "../quota/quota.module";
import { WritingModule } from "../writing/writing.module";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { WritingToolsController } from "./writing-tools.controller";
import { WritingToolsService } from "./writing-tools.service";

@Module({
  imports: [AuthModule, DatasetModule, WritingModule, QuotaModule],
  controllers: [AiController, WritingToolsController],
  providers: [DevOrAdminGuard, AiService, WritingToolsService],
  exports: [AiService, WritingToolsService],
})
export class AiModule {}

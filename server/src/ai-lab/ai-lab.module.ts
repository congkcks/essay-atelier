import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatasetModule } from "../dataset/dataset.module";
import { AiLabController } from "./ai-lab.controller";
import { DevOrAdminGuard } from "./dev-or-admin.guard";
import { Stage1GradingService } from "./stage1-grading.service";

@Module({
  imports: [AuthModule, DatasetModule],
  controllers: [AiLabController],
  providers: [DevOrAdminGuard, Stage1GradingService],
  exports: [Stage1GradingService],
})
export class AiLabModule {}

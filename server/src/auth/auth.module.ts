import { Global, Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AdminGuard, JwtAuthGuard, OptionalAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, OptionalAuthGuard, AdminGuard],
  exports: [AuthService, JwtAuthGuard, OptionalAuthGuard, AdminGuard],
})
export class AuthModule {}

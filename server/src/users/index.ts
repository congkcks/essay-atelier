import { Module } from "@nestjs/common";
import { UsersController, UsersService } from "./users.module";

export { UsersService, UsersController };

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

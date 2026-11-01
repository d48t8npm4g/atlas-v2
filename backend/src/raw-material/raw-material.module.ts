import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RawMaterialController } from "./raw-material.controller";
import { RawMaterialService } from "./raw-material.service";
import { RolesGuard } from "../auth/roles.guard";

@Module({
  imports: [PrismaModule],
  controllers: [RawMaterialController],
  providers: [RawMaterialService, RolesGuard],
})
export class RawMaterialModule {}

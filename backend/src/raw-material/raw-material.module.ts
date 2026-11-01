import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module.js";
import { RawMaterialController } from "./raw-material.controller.js";
import { RawMaterialService } from "./raw-material.service.js";
import { RolesGuard } from "../auth/roles.guard.js";

@Module({
  imports: [PrismaModule],
  controllers: [RawMaterialController],
  providers: [RawMaterialService, RolesGuard],
})
export class RawMaterialModule {}

import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module.js";

import { ProductionBatchController } from "./production-batch.controller.js";
import { ProductionBatchService } from "./production-batch.service.js";
import { RolesGuard } from "../auth/roles.guard.js";

@Module({
  imports: [PrismaModule],
  controllers: [ProductionBatchController],
  providers: [ProductionBatchService, RolesGuard],
})
export class ProductionBatchModule {}

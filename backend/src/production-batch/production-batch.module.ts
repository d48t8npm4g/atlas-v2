import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";

import { ProductionBatchController } from "./production-batch.controller";
import { ProductionBatchService } from "./production-batch.service";
import { RolesGuard } from "../auth/roles.guard";

@Module({
  imports: [PrismaModule],
  controllers: [ProductionBatchController],
  providers: [ProductionBatchService, RolesGuard],
})
export class ProductionBatchModule {}

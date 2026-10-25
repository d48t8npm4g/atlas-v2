import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";

import { ProductionBatchController } from "./production-batch.controller";
import { ProductionBatchService } from "./production-batch.service";

@Module({
  imports: [PrismaModule],
  controllers: [ProductionBatchController],
  providers: [ProductionBatchService],
})
export class ProductionBatchModule {}
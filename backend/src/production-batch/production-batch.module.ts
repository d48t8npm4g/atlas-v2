import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';

import { ProductionBatchController } from './production-batch.controller.js';
import { ProductionBatchService } from './production-batch.service.js';
import { ProductionBatchCostService } from './production-batch-cost.service.js';
import { ProductionLineController } from './production-line.controller.js';
import { ProductionLineService } from './production-line.service.js';
import { ProductionSafetyController } from './production-safety.controller.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [
    ProductionBatchController,
    ProductionLineController,
    ProductionSafetyController,
  ],
  providers: [
    ProductionBatchService,
    ProductionBatchCostService,
    ProductionLineService,
  ],
})
export class ProductionBatchModule {}

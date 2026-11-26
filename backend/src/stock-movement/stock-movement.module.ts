import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';

import { StockMovementController } from './stock-movement.controller.js';
import { StockMovementService } from './stock-movement.service.js';
import { RecentStockMovementController } from './recent-stock-movement.controller.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [StockMovementController, RecentStockMovementController],
  providers: [StockMovementService],
  exports: [StockMovementService],
})
export class StockMovementModule {}

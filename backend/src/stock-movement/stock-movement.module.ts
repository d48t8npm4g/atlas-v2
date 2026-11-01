import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module.js";

import { StockMovementController } from "./stock-movement.controller.js";
import { StockMovementService } from "./stock-movement.service.js";
import { RecentStockMovementController } from "./recent-stock-movement.controller.js";
import { RolesGuard } from "../auth/roles.guard.js";

@Module({
  imports: [PrismaModule],
  controllers: [StockMovementController, RecentStockMovementController],
  providers: [StockMovementService, RolesGuard],
  exports: [StockMovementService],
})
export class StockMovementModule {}

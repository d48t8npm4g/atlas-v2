import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";

import { StockMovementController } from "./stock-movement.controller";
import { StockMovementService } from "./stock-movement.service";
import { RecentStockMovementController } from "./recent-stock-movement.controller";
import { RolesGuard } from "../auth/roles.guard";

@Module({
  imports: [PrismaModule],
  controllers: [StockMovementController, RecentStockMovementController],
  providers: [StockMovementService, RolesGuard],
  exports: [StockMovementService],
})
export class StockMovementModule {}

import { Controller, Get, ParseIntPipe, Query, DefaultValuePipe, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { RolesGuard } from "../auth/roles.guard.js";
import { StockMovementService } from "./stock-movement.service.js";

@Controller("stock-movements")
@UseGuards(JwtAuthGuard, RolesGuard)
export class RecentStockMovementController {
  constructor(private readonly stockMovementService: StockMovementService) {}

  @Get("recent")
  findRecent(
    @Query("limit", new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ) {
    return this.stockMovementService.findRecent(limit);
  }
}

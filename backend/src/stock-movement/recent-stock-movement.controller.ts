import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { StockMovementService } from './stock-movement.service.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';

@Controller('stock-movements')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RecentStockMovementController {
  constructor(private readonly stockMovementService: StockMovementService) {}

  @Get('recent')
  findRecent(
    @Query('limit') limit?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.stockMovementService.findRecent(limit, factoryId);
  }
}

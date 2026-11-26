import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { StockMovementService } from './stock-movement.service.js';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto.js';
import { ReverseStockMovementDto } from './dto/reverse-stock-movement.dto.js';

@Controller('raw-materials/:rawMaterialId/stock-movements')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StockMovementController {
  constructor(private readonly stockMovementService: StockMovementService) {}

  @Get()
  findByRawMaterial(
    @Param('rawMaterialId') rawMaterialId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.stockMovementService.findByRawMaterial(
      rawMaterialId,
      page,
      limit,
      search,
      type,
      fromDate,
      toDate,
      factoryId,
    );
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.WAREHOUSE)
  create(
    @Param('rawMaterialId') rawMaterialId: string,
    @Body() body: CreateStockMovementDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.stockMovementService.create(
      rawMaterialId,
      {
        idempotencyKey: body.idempotencyKey,
        type: body.type,
        quantity: body.quantity,
        unit: body.unit,
        referenceNo: body.referenceNo ?? undefined,
        reason: body.reason ?? undefined,
        notes: body.notes ?? undefined,
        movementDate: body.movementDate
          ? new Date(body.movementDate)
          : undefined,
      },
      factoryId,
    );
  }

  @Post(':movementId/reverse')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.WAREHOUSE)
  reverse(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('movementId') movementId: string,
    @Body() body: ReverseStockMovementDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.stockMovementService.reverse(
      rawMaterialId,
      movementId,
      { idempotencyKey: body.idempotencyKey, reason: body.reason },
      factoryId,
    );
  }
}

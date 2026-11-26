import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CreateProductionLineDto } from './dto/create-production-line.dto.js';
import { ProductionLineService } from './production-line.service.js';

@Controller('production-lines')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductionLineController {
  constructor(private readonly productionLineService: ProductionLineService) {}

  @Get('performance')
  async getPerformance(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionLineService.getPerformance(from, to, factoryId);
  }

  @Get()
  async findAll(@CurrentFactoryId() factoryId?: string) {
    return this.productionLineService.findAll(factoryId);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER)
  async create(
    @Body() dto: CreateProductionLineDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionLineService.create(dto, factoryId);
  }
}

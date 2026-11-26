import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUserResponse } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CreateProductionSafetyIncidentDto } from './dto/create-production-safety-incident.dto.js';
import { ProductionLineService } from './production-line.service.js';

@Controller('production-batches')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductionSafetyController {
  constructor(private readonly productionLineService: ProductionLineService) {}

  @Get(':id/safety-incidents')
  @Roles(
    UserRole.ADMIN,
    UserRole.RESPONSIBLE_MANAGER,
    UserRole.PRODUCTION,
    UserRole.QUALITY,
    UserRole.OPERATOR,
  )
  async findSafetyIncidents(
    @Param('id') id: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionLineService.findSafetyIncidents(id, factoryId);
  }

  @Post(':id/safety-incidents')
  @Roles(
    UserRole.ADMIN,
    UserRole.RESPONSIBLE_MANAGER,
    UserRole.PRODUCTION,
    UserRole.OPERATOR,
  )
  async createSafetyIncident(
    @Param('id') id: string,
    @Body() dto: CreateProductionSafetyIncidentDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionLineService.createSafetyIncident(
      id,
      dto,
      user.id,
      factoryId,
    );
  }
}

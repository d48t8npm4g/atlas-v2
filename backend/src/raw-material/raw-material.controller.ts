import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';

import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { RawMaterialService } from './raw-material.service.js';
import { CreateRawMaterialDto } from './dto/create-raw-material.dto.js';
import { UpdateRawMaterialDto } from './dto/update-raw-material.dto.js';
import { SearchRawMaterialDto } from './dto/search-raw-material.dto.js';

@Controller('raw-materials')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RawMaterialController {
  constructor(private readonly rawMaterialService: RawMaterialService) {}

  @Get('dashboard')
  async dashboard(@CurrentFactoryId() factoryId: string) {
    return this.rawMaterialService.getDashboardStats(factoryId);
  }

  @Get('filter-options')
  async filterOptions(@CurrentFactoryId() factoryId: string) {
    return this.rawMaterialService.getFilterOptions(factoryId);
  }

  @Get('search')
  async search(
    @Query('q') query?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.search(query, factoryId);
  }

  @Get()
  async findAll(
    @Query() query: SearchRawMaterialDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.findAll({ ...query, factoryId });
  }

  @Get(':id/traceability')
  async getTraceability(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.getTraceability(id, factoryId, page, limit);
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.findOne(id, factoryId);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.WAREHOUSE)
  async create(
    @Body() dto: CreateRawMaterialDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.create(dto, factoryId);
  }

  @Put(':id')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.WAREHOUSE)
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateRawMaterialDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.update(id, dto, factoryId);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  async remove(
    @Param('id') id: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.rawMaterialService.remove(id, factoryId);
  }
}

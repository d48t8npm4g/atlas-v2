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
import { AnalysisService } from './analysis.service.js';
import { CreateAnalysisDto, UpdateAnalysisDto } from './dto/analysis.dto.js';
import { UpdateAnalysisStatusDto } from './dto/update-analysis-status.dto.js';

@Controller('raw-materials/:rawMaterialId/analysis')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalysisController {
  constructor(private readonly analysisService: AnalysisService) {}

  @Get()
  findAll(
    @Param('rawMaterialId') rawMaterialId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.analysisService.findAll(
      rawMaterialId,
      page,
      limit,
      search,
      status,
      factoryId,
    );
  }

  @Get(':analysisId')
  findOne(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('analysisId') analysisId: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.analysisService.findOne(rawMaterialId, analysisId, factoryId);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.QUALITY)
  create(
    @Param('rawMaterialId') rawMaterialId: string,
    @Body() body: CreateAnalysisDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.analysisService.create(rawMaterialId, body, factoryId);
  }

  @Put(':analysisId')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.QUALITY)
  update(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('analysisId') analysisId: string,
    @Body() body: UpdateAnalysisDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.analysisService.update(
      rawMaterialId,
      analysisId,
      body,
      factoryId,
    );
  }

  @Put(':analysisId/status')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.QUALITY)
  updateStatus(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('analysisId') analysisId: string,
    @Body() body: UpdateAnalysisStatusDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.analysisService.updateStatus(
      rawMaterialId,
      analysisId,
      body.status,
      factoryId,
    );
  }

  @Delete(':analysisId')
  @Roles(UserRole.ADMIN)
  remove(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('analysisId') analysisId: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.analysisService.remove(rawMaterialId, analysisId, factoryId);
  }
}

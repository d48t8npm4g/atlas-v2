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
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUserResponse } from '../auth/auth.types.js';
import { ProductionBatchService } from './production-batch.service.js';
import { ProductionBatchCostService } from './production-batch-cost.service.js';
import { CreateProductionBatchDto } from './dto/create-production-batch.dto.js';
import { AddProductionMaterialDto } from './dto/add-production-material.dto.js';
import { UpdateProductionBatchStatusDto } from './dto/update-production-batch-status.dto.js';
import { CreateProductionStageDto } from './dto/create-production-stage.dto.js';
import { FinishedProductQualityDecisionDto } from './dto/finished-product-quality-decision.dto.js';
import {
  ProductionStageNoteDto,
  ProductionStagePauseDto,
} from './dto/production-stage-action.dto.js';
import { CreateProductionBatchExpenseDto } from './dto/create-production-batch-expense.dto.js';
import { AllocateSharedOverheadDto } from './dto/allocate-shared-overhead.dto.js';
import { ReverseProductionBatchExpenseDto } from './dto/reverse-production-batch-expense.dto.js';

@Controller('production-batches')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductionBatchController {
  constructor(
    private readonly productionBatchService: ProductionBatchService,
    private readonly productionBatchCostService: ProductionBatchCostService,
  ) {}

  @Get(':id/cost')
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER)
  async findCost(
    @Param('id') id: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchCostService.findCost(id, factoryId);
  }

  @Post('cost/overhead-allocations')
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER)
  async allocateSharedOverhead(
    @Body() dto: AllocateSharedOverheadDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchCostService.allocateSharedOverhead(
      dto,
      user.id,
      factoryId,
    );
  }

  @Post(':id/cost/expenses')
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER)
  async addCostExpense(
    @Param('id') id: string,
    @Body() dto: CreateProductionBatchExpenseDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchCostService.addExpense(
      id,
      dto,
      user.id,
      factoryId,
    );
  }

  @Post(':id/cost/expenses/:expenseId/reverse')
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER)
  async reverseCostExpense(
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @Body() dto: ReverseProductionBatchExpenseDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchCostService.reverseExpense(
      id,
      expenseId,
      dto,
      user.id,
      factoryId,
    );
  }

  @Get('dashboard')
  async dashboard(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('timeZone') timeZone?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.getDashboardSummary(
      from,
      to,
      timeZone,
      factoryId,
    );
  }

  @Get()
  async findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('createdFrom') createdFrom?: string,
    @Query('createdTo') createdTo?: string,
    @Query('completedFrom') completedFrom?: string,
    @Query('completedTo') completedTo?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.findAll({
      factoryId,
      page,
      limit,
      search,
      status,
      createdFrom,
      createdTo,
      completedFrom,
      completedTo,
    });
  }

  @Get('search')
  async search(@Query('q') query = '', @CurrentFactoryId() factoryId?: string) {
    return this.productionBatchService.search(query, factoryId);
  }

  @Get('stage-performance')
  async stagePerformance(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.getStagePerformance(from, to, factoryId);
  }

  @Get(':id/stages')
  async findStages(
    @Param('id') id: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.findStages(id, factoryId);
  }

  @Post(':id/stages')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async createStage(
    @Param('id') id: string,
    @Body() dto: CreateProductionStageDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.createStage(id, dto, factoryId);
  }

  @Delete(':id/stages/:stageId')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async deletePlannedStage(
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.deletePlannedStage(
      id,
      stageId,
      factoryId,
    );
  }

  @Post(':id/stages/:stageId/start')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async startStage(
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.startStage(
      id,
      stageId,
      user.id,
      factoryId,
    );
  }

  @Post(':id/stages/:stageId/pause')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async pauseStage(
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @Body() dto: ProductionStagePauseDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.pauseStage(
      id,
      stageId,
      user.id,
      dto.downtimeReason,
      dto.note,
      factoryId,
    );
  }

  @Post(':id/stages/:stageId/resume')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async resumeStage(
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @Body() dto: ProductionStageNoteDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.resumeStage(
      id,
      stageId,
      user.id,
      dto.note,
      factoryId,
    );
  }

  @Post(':id/stages/:stageId/complete')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async completeStage(
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @Body() dto: ProductionStageNoteDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.completeStage(
      id,
      stageId,
      user.id,
      dto.note,
      factoryId,
    );
  }

  @Post(':id/finished-product-lot/quality-decision')
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER, UserRole.QUALITY)
  async decideFinishedProductQuality(
    @Param('id') id: string,
    @Body() dto: FinishedProductQualityDecisionDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.decideFinishedProductQuality(
      id,
      dto.qualityStatus,
      dto.note,
      user.id,
      factoryId,
    );
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.findOne(id, factoryId);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async create(
    @Body() dto: CreateProductionBatchDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.create(dto, factoryId);
  }

  @Put(':id/status')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateProductionBatchStatusDto,
    @CurrentUser() user: AuthUserResponse,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.updateStatus(
      id,
      dto.status,
      dto.actualQuantity ?? undefined,
      dto.actualQuantitySourceRef,
      factoryId,
      dto.actualQuantityUnit,
      user.id,
    );
  }

  @Post(':id/materials')
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.PRODUCTION)
  async addMaterial(
    @Param('id') productionBatchId: string,
    @Body() dto: AddProductionMaterialDto,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.addMaterial(
      productionBatchId,
      dto.rawMaterialId,
      dto.quantityUsed,
      dto.unit,
      factoryId,
    );
  }

  @Delete(':id/materials/:rawMaterialId')
  @Roles(UserRole.ADMIN)
  async removeMaterial(
    @Param('id') productionBatchId: string,
    @Param('rawMaterialId') rawMaterialId: string,
    @CurrentFactoryId() factoryId?: string,
  ) {
    return this.productionBatchService.removeMaterial(
      productionBatchId,
      rawMaterialId,
      factoryId,
    );
  }
}

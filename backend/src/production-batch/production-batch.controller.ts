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
} from "@nestjs/common";
import { UserRole } from "@prisma/client";

import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { ProductionBatchService } from "./production-batch.service";
import { CreateProductionBatchDto } from "./dto/create-production-batch.dto";
import { AddProductionMaterialDto } from "./dto/add-production-material.dto";
import { UpdateProductionBatchStatusDto } from "./dto/update-production-batch-status.dto";

@Controller("production-batches")
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductionBatchController {
  constructor(
    private readonly productionBatchService: ProductionBatchService,
  ) {}

  @Get()
  async findAll() {
    return this.productionBatchService.findAll();
  }

  @Get("search")
  async search(@Query("q") query = "") {
    return this.productionBatchService.search(query);
  }

  @Get(":id")
  async findOne(@Param("id") id: string) {
    return this.productionBatchService.findOne(id);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  async create(@Body() dto: CreateProductionBatchDto) {
    return this.productionBatchService.create(dto);
  }

  @Put(":id/status")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  async updateStatus(
    @Param("id") id: string,
    @Body() dto: UpdateProductionBatchStatusDto,
  ) {
    return this.productionBatchService.updateStatus(
      id,
      dto.status,
      dto.actualQuantity ?? undefined,
    );
  }

  @Post(":id/materials")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  async addMaterial(
    @Param("id") productionBatchId: string,
    @Body() dto: AddProductionMaterialDto,
  ) {
    return this.productionBatchService.addMaterial(
      productionBatchId,
      dto.rawMaterialId,
      dto.quantityUsed,
      dto.unit,
    );
  }

  @Delete(":id/materials/:rawMaterialId")
  @Roles(UserRole.ADMIN)
  async removeMaterial(
    @Param("id") productionBatchId: string,
    @Param("rawMaterialId") rawMaterialId: string,
  ) {
    return this.productionBatchService.removeMaterial(
      productionBatchId,
      rawMaterialId,
    );
  }
}

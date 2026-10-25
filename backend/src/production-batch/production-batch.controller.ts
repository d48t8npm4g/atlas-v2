import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
} from "@nestjs/common";

import { ProductionBatchStatus } from "@prisma/client";

import { ProductionBatchService } from "./production-batch.service";
import type { CreateProductionBatchDto } from "./dto/create-production-batch.dto";

@Controller("production-batches")
export class ProductionBatchController {
  constructor(
    private readonly productionBatchService: ProductionBatchService,
  ) {}

  @Get()
  async findAll() {
    return this.productionBatchService.findAll();
  }

  @Get(":id")
  async findOne(@Param("id") id: string) {
    return this.productionBatchService.findOne(id);
  }

  @Post()
  async create(@Body() dto: CreateProductionBatchDto) {
    return this.productionBatchService.create(dto);
  }

  @Put(":id/status")
  async updateStatus(
    @Param("id") id: string,
    @Body("status") status: ProductionBatchStatus,
    @Body("actualQuantity") actualQuantity?: number,
  ) {
    return this.productionBatchService.updateStatus(
      id,
      status,
      actualQuantity,
    );
  }

  @Post(":id/materials")
  async addMaterial(
    @Param("id") productionBatchId: string,
    @Body("rawMaterialId") rawMaterialId: string,
    @Body("quantityUsed") quantityUsed: number,
    @Body("unit") unit: string,
  ) {
    return this.productionBatchService.addMaterial(
      productionBatchId,
      rawMaterialId,
      quantityUsed,
      unit,
    );
  }

  @Delete(":id/materials/:rawMaterialId")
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
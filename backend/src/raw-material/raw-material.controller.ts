import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";

import { RawMaterialService } from "./raw-material.service";
import { CreateRawMaterialDto } from "./dto/create-raw-material.dto";
import { UpdateRawMaterialDto } from "./dto/update-raw-material.dto";

@Controller("raw-materials")
export class RawMaterialController {
  constructor(
    private readonly rawMaterialService: RawMaterialService,
  ) {}

  @Get("dashboard")
  async dashboard() {
    return this.rawMaterialService.getDashboardStats();
  }

  @Get()
  async findAll(
    @Query("search") search?: string,
    @Query("supplier") supplier?: string,
    @Query("warehouse") warehouse?: string,
    @Query("coaStatus") coaStatus?: string,
    @Query("analysisStatus") analysisStatus?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.rawMaterialService.findAll({
      search,
      supplier,
      warehouse,
      coaStatus,
      analysisStatus,
      page,
      limit,
    });
  }

  @Get(":id")
  async findOne(
    @Param("id") id: string,
  ) {
    return this.rawMaterialService.findOne(id);
  }

  @Post()
  async create(
    @Body() dto: CreateRawMaterialDto,
  ) {
    return this.rawMaterialService.create(dto);
  }

  @Put(":id")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateRawMaterialDto,
  ) {
    return this.rawMaterialService.update(id, dto);
  }

  @Delete(":id")
  async remove(
    @Param("id") id: string,
  ) {
    return this.rawMaterialService.remove(id);
  }
}
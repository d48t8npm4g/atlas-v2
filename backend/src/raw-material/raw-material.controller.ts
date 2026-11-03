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
import { UserRole } from "../generated/prisma/client.js";

import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import { RolesGuard } from "../auth/roles.guard.js";
import { RawMaterialService } from "./raw-material.service.js";
import { CreateRawMaterialDto } from "./dto/create-raw-material.dto.js";
import { UpdateRawMaterialDto } from "./dto/update-raw-material.dto.js";
import { SearchRawMaterialDto } from "./dto/search-raw-material.dto.js";

@Controller("raw-materials")
@UseGuards(JwtAuthGuard, RolesGuard)
export class RawMaterialController {
  constructor(
    private readonly rawMaterialService: RawMaterialService,
  ) {}

  @Get("dashboard")
  async dashboard() {
    return this.rawMaterialService.getDashboardStats();
  }

  @Get("filter-options")
  async filterOptions() {
    return this.rawMaterialService.getFilterOptions();
  }

  @Get()
  async findAll(@Query() query: SearchRawMaterialDto) {
    return this.rawMaterialService.findAll(query);
  }

  @Get(":id/traceability")
  async getTraceability(@Param("id") id: string) {
    return this.rawMaterialService.getTraceability(id);
  }

  @Get(":id")
  async findOne(
    @Param("id") id: string,
  ) {
    return this.rawMaterialService.findOne(id);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  async create(
    @Body() dto: CreateRawMaterialDto,
  ) {
    return this.rawMaterialService.create(dto);
  }

  @Put(":id")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateRawMaterialDto,
  ) {
    return this.rawMaterialService.update(id, dto);
  }

  @Delete(":id")
  @Roles(UserRole.ADMIN)
  async remove(
    @Param("id") id: string,
  ) {
    return this.rawMaterialService.remove(id);
  }
}

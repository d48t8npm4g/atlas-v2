import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    Post,
    Put,
    UseGuards,
  } from "@nestjs/common";
  import { UserRole } from "@prisma/client";
  import { JwtAuthGuard } from "../auth/jwt-auth.guard";
  import { Roles } from "../auth/roles.decorator";
  import { RolesGuard } from "../auth/roles.guard";
  import { AnalysisService } from "./analysis.service";
  import { CreateAnalysisDto, UpdateAnalysisDto } from "./dto/analysis.dto";
  import { UpdateAnalysisStatusDto } from "./dto/update-analysis-status.dto";

  @Controller("raw-materials/:rawMaterialId/analysis")
  @UseGuards(JwtAuthGuard, RolesGuard)
  export class AnalysisController {
    constructor(
      private readonly analysisService: AnalysisService,
    ) {}

    @Get()
    findAll(
      @Param("rawMaterialId") rawMaterialId: string,
    ) {
      return this.analysisService.findAll(rawMaterialId);
    }

    @Get(":analysisId")
    findOne(
      @Param("rawMaterialId") rawMaterialId: string,
      @Param("analysisId") analysisId: string,
    ) {
      return this.analysisService.findOne(
        rawMaterialId,
        analysisId,
      );
    }

    @Post()
    @Roles(UserRole.ADMIN, UserRole.OPERATOR)
    create(
      @Param("rawMaterialId") rawMaterialId: string,
      @Body() body: CreateAnalysisDto,
    ) {
      return this.analysisService.create(
        rawMaterialId,
        body,
      );
    }

    @Put(":analysisId")
    @Roles(UserRole.ADMIN, UserRole.OPERATOR)
    update(
      @Param("rawMaterialId") rawMaterialId: string,
      @Param("analysisId") analysisId: string,
      @Body() body: UpdateAnalysisDto,
    ) {
      return this.analysisService.update(
        rawMaterialId,
        analysisId,
        body,
      );
    }

    @Put(":analysisId/status")
    @Roles(UserRole.ADMIN, UserRole.OPERATOR)
    updateStatus(
      @Param("rawMaterialId") rawMaterialId: string,
      @Param("analysisId") analysisId: string,
      @Body() body: UpdateAnalysisStatusDto,
    ) {
      return this.analysisService.updateStatus(
        rawMaterialId,
        analysisId,
        body.status,
      );
    }

    @Delete(":analysisId")
    @Roles(UserRole.ADMIN)
    remove(
      @Param("rawMaterialId") rawMaterialId: string,
      @Param("analysisId") analysisId: string,
    ) {
      return this.analysisService.remove(
        rawMaterialId,
        analysisId,
      );
    }
  }

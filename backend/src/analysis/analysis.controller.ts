import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    Post,
    Put,
  } from "@nestjs/common";
  import { AnalysisStatus } from "@prisma/client";
  import { AnalysisService } from "./analysis.service";

  @Controller("raw-materials/:rawMaterialId/analysis")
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
    create(
      @Param("rawMaterialId") rawMaterialId: string,
      @Body() body: any,
    ) {
      return this.analysisService.create(
        rawMaterialId,
        body,
      );
    }

    @Put(":analysisId")
    update(
      @Param("rawMaterialId") rawMaterialId: string,
      @Param("analysisId") analysisId: string,
      @Body() body: any,
    ) {
      return this.analysisService.update(
        rawMaterialId,
        analysisId,
        body,
      );
    }

    @Put(":analysisId/status")
    updateStatus(
      @Param("rawMaterialId") rawMaterialId: string,
      @Param("analysisId") analysisId: string,
      @Body("status") status: AnalysisStatus,
    ) {
      return this.analysisService.updateStatus(
        rawMaterialId,
        analysisId,
        status,
      );
    }

    @Delete(":analysisId")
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
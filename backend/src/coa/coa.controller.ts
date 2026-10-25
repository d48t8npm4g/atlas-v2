import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    Post,
    Put,
  } from "@nestjs/common";

  import { CoaStatus } from "@prisma/client";

  import { CoaService } from "./coa.service";
  import { CreateCoaDto } from "./dto/create-coa.dto";

  @Controller("raw-materials/:rawMaterialId/coa")
  export class CoaController {
    constructor(
      private readonly coaService: CoaService,
    ) {}

    @Get()
    async findAll(
      @Param("rawMaterialId")
      rawMaterialId: string,
    ) {
      return this.coaService.findAll(
        rawMaterialId,
      );
    }

    @Get(":coaId")
    async findOne(
      @Param("rawMaterialId")
      rawMaterialId: string,
      @Param("coaId")
      coaId: string,
    ) {
      return this.coaService.findOne(
        rawMaterialId,
        coaId,
      );
    }

    @Post()
    async create(
      @Param("rawMaterialId")
      rawMaterialId: string,
      @Body()
      dto: CreateCoaDto,
    ) {
      return this.coaService.create(
        rawMaterialId,
        dto,
      );
    }

    @Put(":coaId/status")
    async updateStatus(
      @Param("rawMaterialId")
      rawMaterialId: string,
      @Param("coaId")
      coaId: string,
      @Body("status")
      status: CoaStatus,
    ) {
      return this.coaService.updateStatus(
        rawMaterialId,
        coaId,
        status,
      );
    }

    @Delete(":coaId")
    async remove(
      @Param("rawMaterialId")
      rawMaterialId: string,
      @Param("coaId")
      coaId: string,
    ) {
      return this.coaService.remove(
        rawMaterialId,
        coaId,
      );
    }
  }
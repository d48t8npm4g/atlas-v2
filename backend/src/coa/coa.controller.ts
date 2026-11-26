import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Param,
  Post,
  Get,
  UploadedFile,
  UseInterceptors,
  StreamableFile,
  Put,
  Query,
  UseGuards,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '../generated/prisma/client.js';

import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { CoaService } from './coa.service.js';
import { CreateCoaDto } from './dto/create-coa.dto.js';
import { UpdateCoaStatusDto } from './dto/update-coa-status.dto.js';
import { UpdateCoaMetadataDto } from './dto/update-coa-metadata.dto.js';

@Controller('raw-materials/:rawMaterialId/coa')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoaController {
  constructor(private readonly coaService: CoaService) {}

  @Get()
  async findAll(
    @Param('rawMaterialId')
    rawMaterialId: string,
    @CurrentFactoryId() factoryId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.coaService.findAll(rawMaterialId, page, limit, factoryId);
  }

  @Get(':coaId')
  async findOne(
    @Param('rawMaterialId')
    rawMaterialId: string,
    @Param('coaId')
    coaId: string,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.coaService.findOne(rawMaterialId, coaId, factoryId);
  }

  @Post()
  @Roles(
    UserRole.ADMIN,
    UserRole.OPERATOR,
    UserRole.QUALITY,
    UserRole.WAREHOUSE,
  )
  async create(
    @Param('rawMaterialId')
    rawMaterialId: string,
    @Body()
    dto: CreateCoaDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.coaService.create(rawMaterialId, dto, factoryId);
  }

  @Put(':coaId')
  @Roles(
    UserRole.ADMIN,
    UserRole.OPERATOR,
    UserRole.QUALITY,
    UserRole.WAREHOUSE,
  )
  async updateMetadata(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('coaId') coaId: string,
    @Body() dto: UpdateCoaMetadataDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.coaService.updateMetadata(rawMaterialId, coaId, dto, factoryId);
  }

  @Post(':coaId/file')
  @Roles(
    UserRole.ADMIN,
    UserRole.OPERATOR,
    UserRole.QUALITY,
    UserRole.WAREHOUSE,
  )
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
      fileFilter: (_request, file, callback) => {
        // Some browsers submit a valid local file as application/octet-stream.
        // The service verifies its signature before storing it.
        const allowed = [
          'application/pdf',
          'image/png',
          'image/jpeg',
          'application/octet-stream',
        ].includes(file.mimetype);
        callback(
          allowed
            ? null
            : new BadRequestException('Choose a PDF, PNG, or JPEG file.'),
          allowed,
        );
      },
    }),
  )
  async uploadFile(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('coaId') coaId: string,
    @CurrentFactoryId() factoryId: string,
    @UploadedFile() file?: { mimetype: string; buffer: Buffer },
  ) {
    if (!file) {
      throw new BadRequestException('Select a file to upload.');
    }
    return this.coaService.uploadFile(rawMaterialId, coaId, file, factoryId);
  }

  @Get(':coaId/file')
  async downloadFile(
    @Param('rawMaterialId') rawMaterialId: string,
    @Param('coaId') coaId: string,
    @Res({ passthrough: true }) response: Response,
    @CurrentFactoryId() factoryId: string,
  ) {
    const file = await this.coaService.getFileForDownload(
      rawMaterialId,
      coaId,
      factoryId,
    );
    response.setHeader('Cache-Control', 'private, no-store, max-age=0');
    response.setHeader('Pragma', 'no-cache');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const asciiFilename = file.downloadName
      .replace(/[^\x20-\x7e]|["\\]/g, '_')
      .slice(0, 160);
    const encodedFilename = encodeURIComponent(file.downloadName).replace(
      /[!'()*]/g,
      (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );

    return new StreamableFile(file.stream, {
      type: 'application/octet-stream',
      disposition: `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`,
    });
  }

  @Put(':coaId/status')
  @Roles(UserRole.ADMIN, UserRole.RESPONSIBLE_MANAGER, UserRole.QUALITY)
  async updateStatus(
    @Param('rawMaterialId')
    rawMaterialId: string,
    @Param('coaId')
    coaId: string,
    @Body() dto: UpdateCoaStatusDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.coaService.updateStatus(
      rawMaterialId,
      coaId,
      dto.status,
      factoryId,
    );
  }

  @Delete(':coaId')
  @Roles(UserRole.ADMIN)
  async remove(
    @Param('rawMaterialId')
    rawMaterialId: string,
    @Param('coaId')
    coaId: string,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.coaService.remove(rawMaterialId, coaId, factoryId);
  }
}

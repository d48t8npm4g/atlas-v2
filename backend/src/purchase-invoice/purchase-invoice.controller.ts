import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { UserRole } from '../generated/prisma/client.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  CreatePurchaseInvoiceDto,
  PostPurchaseInvoiceDto,
  UpdatePurchaseInvoiceDto,
} from './dto/create-purchase-invoice.dto.js';
import { PurchaseInvoiceService } from './purchase-invoice.service.js';

@Controller('purchase-invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PurchaseInvoiceController {
  constructor(private readonly service: PurchaseInvoiceService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE, UserRole.RESPONSIBLE_MANAGER)
  findAll(
    @CurrentFactoryId() factoryId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.service.findAll(factoryId, page, limit, status, search);
  }

  @Get(':invoiceId')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE, UserRole.RESPONSIBLE_MANAGER)
  findOne(
    @Param('invoiceId') invoiceId: string,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.findOne(invoiceId, factoryId);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  create(
    @Body() body: CreatePurchaseInvoiceDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.create(body, factoryId);
  }

  @Put(':invoiceId')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  update(
    @Param('invoiceId') invoiceId: string,
    @Body() body: UpdatePurchaseInvoiceDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.update(invoiceId, body, factoryId);
  }

  @Post(':invoiceId/post')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  post(
    @Param('invoiceId') invoiceId: string,
    @Body() body: PostPurchaseInvoiceDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.post(invoiceId, body.idempotencyKey, factoryId);
  }

  @Post(':invoiceId/cancel')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  cancel(
    @Param('invoiceId') invoiceId: string,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.cancel(invoiceId, factoryId);
  }

  @Post(':invoiceId/file')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
      fileFilter: (_request, file, callback) => {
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
  uploadFile(
    @Param('invoiceId') invoiceId: string,
    @CurrentFactoryId() factoryId: string,
    @UploadedFile()
    file?: { mimetype: string; buffer: Buffer; originalname?: string },
  ) {
    if (!file) throw new BadRequestException('Select a file to upload.');
    return this.service.uploadFile(invoiceId, file, factoryId);
  }

  @Get(':invoiceId/file')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE, UserRole.RESPONSIBLE_MANAGER)
  async downloadFile(
    @Param('invoiceId') invoiceId: string,
    @Res({ passthrough: true }) response: Response,
    @CurrentFactoryId() factoryId: string,
  ) {
    const file = await this.service.getFileForDownload(invoiceId, factoryId);
    response.setHeader('Cache-Control', 'private, no-store, max-age=0');
    response.setHeader('Pragma', 'no-cache');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const asciiFilename = file.downloadName
      .replace(/[^\x20-\x7e]|["\\]/g, '_')
      .slice(0, 180);
    const encodedFilename = encodeURIComponent(file.downloadName).replace(
      /[!'()*]/g,
      (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return new StreamableFile(file.stream, {
      type: 'application/octet-stream',
      disposition: `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`,
    });
  }
}

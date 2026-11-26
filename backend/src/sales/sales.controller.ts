import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUserResponse } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  CreateSalesInvoiceDto,
  CreateSalesReturnDto,
  PostSalesInvoiceDto,
} from './dto/sales-invoice.dto.js';
import { SalesService } from './sales.service.js';

@Controller('sales-invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SalesController {
  constructor(private readonly service: SalesService) {}

  @Get('available-lots')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE, UserRole.RESPONSIBLE_MANAGER)
  availableLots(@CurrentFactoryId() factoryId: string) {
    return this.service.availableLots(factoryId);
  }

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
    @Body() body: CreateSalesInvoiceDto,
    @CurrentFactoryId() factoryId: string,
    @CurrentUser() user: AuthUserResponse,
  ) {
    return this.service.create(body, factoryId, user.id);
  }

  @Put(':invoiceId')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  update(
    @Param('invoiceId') invoiceId: string,
    @Body() body: CreateSalesInvoiceDto,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.update(invoiceId, body, factoryId);
  }

  @Post(':invoiceId/post')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  post(
    @Param('invoiceId') invoiceId: string,
    @Body() body: PostSalesInvoiceDto,
    @CurrentFactoryId() factoryId: string,
    @CurrentUser() user: AuthUserResponse,
  ) {
    return this.service.post(
      invoiceId,
      body.idempotencyKey,
      user.id,
      factoryId,
    );
  }

  @Post(':invoiceId/cancel')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  cancel(
    @Param('invoiceId') invoiceId: string,
    @CurrentFactoryId() factoryId: string,
  ) {
    return this.service.cancel(invoiceId, factoryId);
  }

  @Post(':invoiceId/returns')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE)
  createReturn(
    @Param('invoiceId') invoiceId: string,
    @Body() body: CreateSalesReturnDto,
    @CurrentFactoryId() factoryId: string,
    @CurrentUser() user: AuthUserResponse,
  ) {
    return this.service.createReturn(invoiceId, body, user.id, factoryId);
  }
}

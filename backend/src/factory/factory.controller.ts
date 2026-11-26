import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';
import { CurrentFactoryId } from '../auth/current-factory.decorator.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { AuthUserResponse } from '../auth/auth.types.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CreateFactoryDto } from './dto/create-factory.dto.js';
import { CreateFactoryMembershipDto } from './dto/create-factory-membership.dto.js';
import { UpdateFactoryMembershipDto } from './dto/update-factory-membership.dto.js';
import { UpdateFactoryDto } from './dto/update-factory.dto.js';
import { FactoryService } from './factory.service.js';

@Controller('factories')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FactoryController {
  constructor(private readonly factoryService: FactoryService) {}

  @Get()
  findMemberships(@CurrentUser() user: AuthUserResponse) {
    return this.factoryService.findMemberships(user.id);
  }

  @Get('managed')
  @Roles(UserRole.ADMIN)
  findManagedFactories(@CurrentUser() user: AuthUserResponse) {
    return this.factoryService.findManagedFactories(user.id);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  createFactory(
    @CurrentUser() user: AuthUserResponse,
    @Body() dto: CreateFactoryDto,
  ) {
    return this.factoryService.createFactory(user.id, dto);
  }

  @Patch(':factoryId')
  @Roles(UserRole.ADMIN)
  updateFactory(
    @CurrentUser() user: AuthUserResponse,
    @Param('factoryId') factoryId: string,
    @Body() dto: UpdateFactoryDto,
  ) {
    return this.factoryService.updateFactory(factoryId, user.id, dto);
  }

  @Get('current/members')
  @Roles(UserRole.ADMIN)
  findCurrentMembers(@CurrentFactoryId() factoryId: string) {
    return this.factoryService.findCurrentMembers(factoryId);
  }

  @Post('current/members')
  @Roles(UserRole.ADMIN)
  addMember(
    @CurrentFactoryId() factoryId: string,
    @CurrentUser() actor: AuthUserResponse,
    @Body() dto: CreateFactoryMembershipDto,
  ) {
    return this.factoryService.addMember(factoryId, actor.id, dto);
  }

  @Patch('current/members/:userId')
  @Roles(UserRole.ADMIN)
  updateMember(
    @CurrentFactoryId() factoryId: string,
    @CurrentUser() actor: AuthUserResponse,
    @Param('userId') userId: string,
    @Body() dto: UpdateFactoryMembershipDto,
  ) {
    return this.factoryService.updateMember(factoryId, userId, actor.id, dto);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '../generated/prisma/client.js';
import type { Request, Response } from 'express';
import {
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
  getLoginCookieOptions,
} from './auth-cookie.js';
import { AuthService } from './auth.service.js';
import type { AuthUserResponse } from './auth.types.js';
import { LoginDto } from './dto/login.dto.js';
import { CurrentUser } from './current-user.decorator.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { Roles } from './roles.decorator.js';
import { RolesGuard } from './roles.guard.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { ResetUserPasswordDto } from './dto/reset-user-password.dto.js';
import { RequestPasswordResetDto } from './dto/request-password-reset.dto.js';
import { ConfirmPasswordResetDto } from './dto/confirm-password-reset.dto.js';
import { MailService } from '../mail/mail.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly mailService: MailService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthUserResponse> {
    const { token, user } = await this.authService.login(dto, request.ip);
    response.cookie(AUTH_COOKIE_NAME, token, getLoginCookieOptions());
    return user;
  }

  @Post('password-reset/request')
  @HttpCode(202)
  async requestPasswordReset(
    @Body() dto: RequestPasswordResetDto,
    @Req() request: Request,
  ): Promise<{ message: string; emailDeliveryConfigured: boolean }> {
    await this.authService.requestPasswordReset(dto.email, request.ip);
    return {
      message: 'If an active account exists for that email, reset instructions will be sent.',
      emailDeliveryConfigured: this.mailService.isConfigured(),
    };
  }

  @Post('password-reset/confirm')
  @HttpCode(200)
  confirmPasswordReset(
    @Body() dto: ConfirmPasswordResetDto,
  ): Promise<{ ok: true }> {
    return this.authService.confirmPasswordReset(dto.token, dto.password);
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) response: Response): { ok: true } {
    response.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
    return { ok: true };
  }

  @Get('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  findUsers() {
    return this.authService.findUsers();
  }

  @Get('audit-logs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  findAuditLogs(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('search') search?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.authService.findAuditLogs(page, limit, search, fromDate, toDate);
  }

  @Post('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  createUser(@Body() dto: CreateUserDto) {
    return this.authService.createUser(dto);
  }

  @Patch('users/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  updateUser(
    @Param('id') userId: string,
    @CurrentUser() actor: AuthUserResponse,
    @Body() dto: UpdateUserDto,
  ) {
    return this.authService.updateUser(userId, actor.id, dto);
  }

  @Patch('users/:id/password')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  resetUserPassword(
    @Param('id') userId: string,
    @CurrentUser() actor: AuthUserResponse,
    @Body() dto: ResetUserPasswordDto,
  ) {
    return this.authService.resetUserPassword(userId, actor.id, dto.password);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUserResponse): AuthUserResponse {
    return user;
  }

  @Patch('me/password')
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @CurrentUser() user: AuthUserResponse,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.changePassword(user.id, dto);
    response.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
    return { ok: true };
  }
}

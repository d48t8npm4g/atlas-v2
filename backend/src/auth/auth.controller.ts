import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import {
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
  getLoginCookieOptions,
} from "./auth-cookie";
import { AuthService } from "./auth.service";
import type { AuthUserResponse } from "./auth.types";
import { LoginDto } from "./dto/login.dto";
import { CurrentUser } from "./current-user.decorator";
import { JwtAuthGuard } from "./jwt-auth.guard";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("login")
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthUserResponse> {
    const { token, user } = await this.authService.login(dto);
    response.cookie(AUTH_COOKIE_NAME, token, getLoginCookieOptions());
    return user;
  }

  @Post("logout")
  @HttpCode(200)
  logout(@Res({ passthrough: true }) response: Response): { ok: true } {
    response.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
    return { ok: true };
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUserResponse): AuthUserResponse {
    return user;
  }
}

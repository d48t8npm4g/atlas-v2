import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthUserResponse } from "./auth.types";
import type { LoginDto } from "./dto/login.dto";

const INVALID_CREDENTIALS = "Invalid credentials";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async login(
    dto: LoginDto,
  ): Promise<{ token: string; user: AuthUserResponse }> {
    const user = await this.prisma.user.findFirst({
      where: {
        email: {
          equals: dto.email.trim(),
          mode: "insensitive",
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    let passwordValid = false;
    try {
      passwordValid = await argon2.verify(user.passwordHash, dto.password);
    } catch {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (!passwordValid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const token = await this.jwtService.signAsync({
      sub: user.id,
      role: user.role,
    });

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isActive: user.isActive,
      },
    };
  }
}

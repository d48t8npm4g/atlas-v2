import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { getJwtSecret } from '../config/jwt-secret.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { readAuthCookie } from './auth-cookie.js';
import type { AuthUserResponse } from './auth.types.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';

type JwtPayload = {
  sub: string;
  role: string;
  ver?: number;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      passReqToCallback: true,
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: Request): string | null => {
          return readAuthCookie(request?.cookies as unknown);
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(),
      algorithms: ['HS256'],
    });
  }

  async validate(
    request: Request,
    payload: JwtPayload,
  ): Promise<AuthUserResponse> {
    if (!payload?.sub) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });

    if (!user || !user.isActive || (payload.ver ?? 0) !== user.authVersion) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const selectedFactory = request.get('x-atlas-factory-id')?.trim();
    const factoryId = selectedFactory || DEFAULT_FACTORY_ID;

    const membership = await this.prisma.factoryMembership.findUnique({
      where: {
        userId_factoryId: {
          userId: user.id,
          factoryId,
        },
      },
      select: {
        role: true,
        isActive: true,
        factory: { select: { id: true, isActive: true } },
      },
    });
    if (!membership?.isActive || !membership.factory.isActive) {
      throw new ForbiddenException('No active factory access is assigned.');
    }

    (request as Request & { factoryId?: string }).factoryId = factoryId;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: membership.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
    };
  }
}

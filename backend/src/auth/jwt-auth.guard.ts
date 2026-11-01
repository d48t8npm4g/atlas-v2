import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { AuthUserResponse } from './auth.types.js';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isAuthenticated = (await super.canActivate(context)) as boolean;
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: AuthUserResponse }>();

    if (
      request.user.mustChangePassword &&
      !(
        request.originalUrl.split('?')[0] === '/auth/me' &&
        request.method === 'GET'
      ) &&
      !(
        request.originalUrl.split('?')[0] === '/auth/me/password' &&
        request.method === 'PATCH'
      )
    ) {
      throw new ForbiddenException('Change your temporary password first.');
    }

    return isAuthenticated;
  }
}

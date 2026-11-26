import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';

type FactoryRequest = Request & { factoryId?: string };

export const CurrentFactoryId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<FactoryRequest>();
    if (!request.factoryId) {
      throw new ForbiddenException('No active factory access is assigned.');
    }
    return request.factoryId;
  },
);

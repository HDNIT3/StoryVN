import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { RedisService } from '../../modules/redis/redis.service.js';
import { UserStatus } from '../../modules/users/schemas/user.schema.js';
import { UsersService } from '../../modules/users/services/users.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ErrorCode } from '../enums/error-code.enum.js';
import { getJwtSecret } from '../../config/jwt-secrets.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private jwtService: JwtService,
    private redisService: RedisService,
    private usersService: UsersService,
    private configService: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const token = this.extractToken(request);
    if (isPublic) {
      await this.authenticateOptional(request, token);
      return true;
    }

    if (!token) {
      throw new UnauthorizedException(ErrorCode.UNAUTHORIZED);
    }

    const isBlacklisted = await this.redisService.get(`blacklist:token:${token}`);
    if (isBlacklisted) {
      throw new UnauthorizedException(ErrorCode.TOKEN_REVOKED);
    }

    // 2. Xác thực JWT token
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(token, { secret: this.jwtSecret() });
    } catch {
      throw new UnauthorizedException(ErrorCode.TOKEN_EXPIRED);
    }

    if (!payload || !payload.sub) {
      throw new UnauthorizedException(ErrorCode.UNAUTHORIZED);
    }

    if (payload.tokenType && payload.tokenType !== 'access') {
      throw new UnauthorizedException(ErrorCode.UNAUTHORIZED);
    }

    // 3. Tìm kiếm người dùng trong MongoDB
    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException(ErrorCode.USER_NOT_FOUND);
    }

    // 4. Kiểm tra trạng thái tài khoản
    if (user.status === UserStatus.BANNED) {
      throw new ForbiddenException(ErrorCode.ACCOUNT_BANNED);
    }

    // 5. Kiểm tra versionToken để hỗ trợ logout toàn thiết bị
    if (
      (payload.versionToken ?? 0) !== (user.versionToken || 0)
    ) {
      throw new UnauthorizedException(ErrorCode.TOKEN_EXPIRED);
    }

    this.attachUser(request, user, token);
    return true;
  }

  private extractToken(request: Request): string | undefined {
    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) return authHeader.substring(7).trim();
    if (request.query && typeof request.query.token === 'string') return request.query.token.trim();
    return undefined;
  }

  private jwtSecret(): string {
    return getJwtSecret(this.configService, 'JWT_SECRET');
  }

  private attachUser(request: Request, user: unknown, token: string): void {
    (request as any).user = user;
    (request as any).token = token;
  }

  private async authenticateOptional(request: Request, token?: string): Promise<void> {
    if (!token) return;
    try {
      if (await this.redisService.get(`blacklist:token:${token}`)) return;
      const payload = await this.jwtService.verifyAsync(token, { secret: this.jwtSecret() });
      if (!payload?.sub || (payload.tokenType && payload.tokenType !== 'access')) return;
      const user = await this.usersService.findById(payload.sub);
      if (!user || user.status === UserStatus.BANNED ||
          (payload.versionToken ?? 0) !== (user.versionToken || 0)) return;
      this.attachUser(request, user, token);
    } catch {
      // Optional authentication keeps invalid credentials or storage failures as guests.
    }
  }
}

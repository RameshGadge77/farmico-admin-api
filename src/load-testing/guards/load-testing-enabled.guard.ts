import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class LoadTestingEnabledGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(_context: ExecutionContext): boolean {
    const enabled = this.configService.get<string>('ENABLE_LOAD_TESTING');
    const isEnabled =
      typeof enabled === 'string' &&
      ['true', '1', 'yes'].includes(enabled.trim().toLowerCase());

    if (!isEnabled) {
      throw new ForbiddenException(
        'Load testing is disabled. Set ENABLE_LOAD_TESTING=true to enable.',
      );
    }

    return true;
  }
}

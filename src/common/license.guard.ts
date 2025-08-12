import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LicensesService } from '../licenses/licenses.service';
import { LicenseType } from '../licenses/license.schema';

export const REQUIRED_LICENSE_KEY = 'requiredLicense';
export const ANY_LICENSE_KEY = 'anyLicense';

// Decorator to require a specific license type
export const RequiredLicense = (licenseType: LicenseType) =>
  SetMetadata(REQUIRED_LICENSE_KEY, licenseType);

// Decorator to require any valid license
export const RequiredAnyLicense = () => SetMetadata(ANY_LICENSE_KEY, true);

@Injectable()
export class LicenseGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private licensesService: LicensesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredLicense = this.reflector.getAllAndOverride<LicenseType>(
      REQUIRED_LICENSE_KEY,
      [context.getHandler(), context.getClass()],
    );

    const anyLicense = this.reflector.getAllAndOverride<boolean>(
      ANY_LICENSE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredLicense && !anyLicense) {
      return true; // No license requirement
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    const hasValidLicense = await this.licensesService.checkLicense(
      user.userId,
      requiredLicense, // Pass undefined if anyLicense is true
    );

    if (!hasValidLicense) {
      const message = requiredLicense
        ? `Valid ${requiredLicense} license required for this operation`
        : 'Valid license required for this operation';
      throw new ForbiddenException(message);
    }

    return true;
  }
}

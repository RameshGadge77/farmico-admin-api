import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from './roles.enum';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles?.length) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();
    if (!user) {
      throw new ForbiddenException('Admin authentication required');
    }

    const userRole = this.normalizeRole(user?.role);
    const allowed = requiredRoles.some(
      (role) => this.normalizeRole(role) === userRole,
    );

    if (!allowed) {
      throw new ForbiddenException('Admin access required');
    }

    return true;
  }

  private normalizeRole(role?: string): string | undefined {
    if (!role) {
      return undefined;
    }

    const normalized = role.trim().toLowerCase().replace(/-/g, '_');
    if (normalized === 'super_admin' || normalized === 'superadmin') {
      return Role.SUPER_ADMIN;
    }
    if (normalized === 'admin') {
      return Role.ADMIN;
    }
    if (normalized === 'user') {
      return Role.USER;
    }

    return role;
  }
}

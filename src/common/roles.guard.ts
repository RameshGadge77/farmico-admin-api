import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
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

    if (!requiredRoles) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();
    const userRole = this.normalizeRole(user?.role);
    return requiredRoles.some((role) => this.normalizeRole(role) === userRole);
  }

  private normalizeRole(role?: string): string | undefined {
    if (role === 'super_admin') {
      return Role.SUPER_ADMIN;
    }

    return role;
  }
}

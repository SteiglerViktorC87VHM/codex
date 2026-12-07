import {
  Injectable,
  CanActivate,
  ExecutionContext,
  BadRequestException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Reflector } from '@nestjs/core';
import { STORE_PERMISSION_KEY } from '../decorators/require-store-permission.decorator';
import {
  StoreAccessService,
  type StoreActor,
  type TeamPermission,
} from '../../store-team/store-access.service';

interface StorePermissionRequest {
  user?: StoreActor & { roles?: unknown };
  params: { storeId?: unknown };
  body?: { storeId?: unknown };
  query?: { storeId?: unknown };
  authorizedStoreId?: string;
}

@Injectable()
export class StorePermissionGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private readonly storeAccess: StoreAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Megkeressük, hogy van-e @RequireStorePermission dekorátor a végponton
    const requiredPermission = this.reflector.getAllAndOverride<TeamPermission>(
      STORE_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Ha nincsen külön jogkötés a végponthoz, átengedjük
    if (!requiredPermission) {
      return true;
    }

    const request = context.switchToHttp().getRequest<StorePermissionRequest>();
    const user = request.user;

    // --- BIZTONSÁGOS ADMIN ELLENŐRZÉS ---
    const rawRoles = user?.role || user?.roles;
    const userRoles = Array.isArray(rawRoles) ? rawRoles : [rawRoles];
    const isAdmin = userRoles.some(
      (r) => typeof r === 'string' && r.toUpperCase() === 'ADMIN',
    );

    const storeId =
      request.params.storeId ?? request.body?.storeId ?? request.query?.storeId;
    if (
      storeId !== undefined &&
      (typeof storeId !== 'string' || !isUUID(storeId))
    ) {
      throw new BadRequestException('Érvénytelen boltazonosító!');
    }
    if (isAdmin) return true;
    if (!storeId) {
      throw new BadRequestException(
        'A kérésből hiányzik a bolt azonosítója (storeId)!',
      );
    }

    await this.storeAccess.validateStoreAccess(
      storeId,
      user,
      requiredPermission,
    );

    // A guard által ellenőrzött bolti kontextus, nem a DTO-ból olvassuk vissza.
    request.authorizedStoreId = storeId;

    return true;
  }
}

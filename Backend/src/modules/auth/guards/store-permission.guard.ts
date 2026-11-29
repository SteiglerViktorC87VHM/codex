import { Injectable, CanActivate, ExecutionContext, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { STORE_PERMISSION_KEY } from '../decorators/require-store-permission.decorator';
import { StoreTeamService } from '../../store-team/store-team.service';

@Injectable()
export class StorePermissionGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private storeTeamService: StoreTeamService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Megkeressük, hogy van-e @RequireStorePermission dekorátor a végponton
    const requiredPermission = this.reflector.getAllAndOverride<string>(
      STORE_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Ha nincsen külön jogkötés a végponthoz, átengedjük
    if (!requiredPermission) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // --- BIZTONSÁGOS ADMIN ELLENŐRZÉS ---
    const rawRoles = user?.role || user?.roles;
    const userRoles = Array.isArray(rawRoles) ? rawRoles : [rawRoles];
    const isAdmin = userRoles.some(r => typeof r === 'string' && r.toUpperCase() === 'ADMIN');

    // Ha a felhasználó platform szintű ADMIN, azonnal átengedjük!
    // Nincs szükség bolti tagság ellenőrzésre egy globális admin esetében.
    if (isAdmin) {
      return true;
    }
    // ------------------------------------

    // Kinyerjük a storeId-t az URL paraméterekből (:storeId), a body-ból vagy query-ből
    const storeId = request.params.storeId || request.body?.storeId || request.query?.storeId;

    if (!storeId) {
      throw new BadRequestException('A kérésből hiányzik a bolt azonosítója (storeId)!');
    }

    // Meghívjuk a központi validátort a StoreTeamService-ből (csak nem-adminok esetén)
    await this.storeTeamService.validateStoreAccess(storeId, user, requiredPermission as any);

    // A guard által ellenőrzött bolti kontextus, nem a DTO-ból olvassuk vissza.
    request.authorizedStoreId = storeId;

    return true;
  }
}
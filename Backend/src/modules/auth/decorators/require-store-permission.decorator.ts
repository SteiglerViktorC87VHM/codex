import { SetMetadata } from '@nestjs/common';
import { StoreRole } from '../../store-team/entities/store-role.entity';

export const STORE_PERMISSION_KEY = 'store_permission';
export const RequireStorePermission = (permission: keyof StoreRole) =>
  SetMetadata(STORE_PERMISSION_KEY, permission);
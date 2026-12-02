import { SetMetadata } from '@nestjs/common';
import type { TeamPermission } from '../../store-team/store-access.service';

export const STORE_PERMISSION_KEY = 'store_permission';
export const RequireStorePermission = (permission: TeamPermission) =>
  SetMetadata(STORE_PERMISSION_KEY, permission);

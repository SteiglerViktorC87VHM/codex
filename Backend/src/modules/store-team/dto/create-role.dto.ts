import { IsString, IsBoolean, IsOptional } from 'class-validator';

export class CreateStoreRoleDto {
  @IsString()
  name!: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  canManageOrders?: boolean;

  @IsBoolean()
  @IsOptional()
  canManageProducts?: boolean;

  @IsBoolean()
  @IsOptional()
  canEditBuilder?: boolean;

  @IsBoolean()
  @IsOptional()
  canManageTeam?: boolean;

  @IsBoolean()
  @IsOptional()
  canManagePlugins?: boolean;

  @IsBoolean()
  @IsOptional()
  canManageAnalytics?: boolean;

  @IsBoolean()
  @IsOptional()
  canManageStore?: boolean;

  @IsOptional()
  @IsBoolean()
  canManageCustomers?: boolean;

  @IsOptional()
  @IsBoolean()
  canManageReviews?: boolean;

  @IsOptional()
  @IsBoolean()
  canViewAuditLogs?: boolean;
}

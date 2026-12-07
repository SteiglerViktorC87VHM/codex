import { IsEmail, IsUUID, IsOptional } from 'class-validator';

export class InviteMemberDto {
  @IsEmail()
  email: string;

  @IsUUID()
  @IsOptional()
  roleId?: string; // Opcionális, ha nem ad rangot elsőre
}

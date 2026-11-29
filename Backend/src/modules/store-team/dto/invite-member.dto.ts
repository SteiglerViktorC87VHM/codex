import { IsEmail, IsString, IsOptional } from 'class-validator';

export class InviteMemberDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsOptional()
  roleId?: string; // Opcionális, ha nem ad rangot elsőre
}
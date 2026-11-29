import { IsString, IsNotEmpty, IsOptional, IsObject } from 'class-validator';

export class CreatePluginDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  identifier: string;

  @IsString()
  @IsNotEmpty()
  version: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsNotEmpty()
  sdk_version: string;

  @IsObject()
  @IsOptional()
  ui_manifest?: any;

  @IsString()
  @IsNotEmpty()
  category: string;

}

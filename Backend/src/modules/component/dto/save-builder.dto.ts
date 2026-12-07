import { Type } from 'class-transformer';
import {
  IsArray,
  IsDefined,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

class BuilderConfigDto {
  @IsOptional()
  @IsString()
  primaryColor?: string;

  @IsOptional()
  @IsString()
  secondaryColor?: string;

  @IsOptional()
  @IsString()
  backgroundColor?: string;

  @IsOptional()
  @IsString()
  logoUrl?: string | null;
}

class BuilderPageDto {
  @IsUUID('4')
  id!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  slug!: string;

  @IsOptional()
  @IsObject()
  settings?: Record<string, any>;

  @IsArray()
  components!: unknown[];
}

export class SaveBuilderDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => BuilderConfigDto)
  config!: BuilderConfigDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BuilderPageDto)
  pages!: BuilderPageDto[];
}

import {
  IsString,
  IsNumber,
  IsInt,
  Max,
  IsOptional,
  IsUUID,
  Min,
  IsArray,
  IsBoolean,
  IsObject,
  MaxLength,
  Matches,
} from 'class-validator';

export class CreateProductDto {
  @IsString()
  @Matches(/\S/, { message: 'A termék neve kötelező.' })
  name: string;

  @IsNumber()
  @Min(0)
  @Max(99_999_999.99)
  price: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(99_999_999.99)
  compareAtPrice?: number | null;

  @IsInt()
  @Min(0)
  @Max(2147483647)
  stock: number;

  @IsOptional()
  @IsString()
  categoryName?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  shortDescription?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  sku?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  brand?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(99_999.999)
  weight?: number | null;

  @IsOptional()
  @IsObject()
  specifications?: Record<string, string>;

  
}

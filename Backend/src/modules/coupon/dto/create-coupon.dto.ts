// create-coupon.dto.ts
import {
  IsString,
  IsNotEmpty,
  IsIn,
  IsNumber,
  Min,
  IsOptional,
  IsBoolean,
  IsDateString,
  IsUUID,
  IsArray,
  IsInt,
  MaxLength,
  Max,
} from 'class-validator';

export interface CouponCartItemInput {
  productId: string;
  unitPrice: number;
  quantity: number;
  categoryId?: string | null;
}

export class CreateCouponDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;

  @IsIn(['PERCENTAGE', 'FIXED'])
  discountType!: 'PERCENTAGE' | 'FIXED';

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99999999.99)
  discountValue!: number;

  @IsOptional()
  @IsIn(['ALL_PRODUCTS', 'CATEGORY', 'SPECIFIC_PRODUCTS'])
  scope?: 'ALL_PRODUCTS' | 'CATEGORY' | 'SPECIFIC_PRODUCTS';

  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  productIds?: string[] | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  everyNthItem?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  minOrderAmount?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  maxDiscountAmount?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  maxUses?: number | null;

  @IsOptional()
  @IsDateString({ strict: true, strictSeparator: true })
  expiresAt?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

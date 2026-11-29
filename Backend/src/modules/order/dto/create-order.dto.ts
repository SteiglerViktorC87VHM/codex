import { IsString, IsNumber, IsArray, IsOptional, IsUUID, ValidateNested, IsEnum, IsNotEmpty, IsEmail, IsBoolean, MaxLength, Matches, IsInt, Min, Max, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { CreateOrderItemDto } from './create-order-item.dto';

export enum OrderStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  FELDOLGOZAS_ALATT = 'FELDOLGOZAS_ALATT',
  SHIPPED = 'SHIPPED',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
}

export class CreateOrderDto {
  @IsUUID()
  store_id!: string;

  @IsOptional()
  @IsUUID()
  user_id?: string;

  @IsString()
  @IsNotEmpty()
  customerName!: string;

  @IsEmail()
  @IsNotEmpty()
  customerEmail!: string;

  @IsString()
  @IsNotEmpty()
  city!: string;

  // Régi kliens kompatibilitás; automatikus számlázáshoz szükséges.
  @IsOptional()
  @Matches(/^\d{4}$/)
  shippingZip?: string;

  @IsString()
  @IsNotEmpty()
  address!: string;

  @IsString()
  @IsNotEmpty()
  phone!: string;

  @IsNumber()
  total!: number;

  // A client expectation is a precondition, never the source of pricing.
  @ValidateIf((_obj, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(99999999)
  expectedTotal?: number;

  // Explicit recovery of an existing checkout attempt, never a new order.
  @ValidateIf((_obj, value) => value !== undefined)
  @IsBoolean()
  resumeOnly?: boolean;

  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  @IsOptional()
  @IsBoolean()
  subscribeToNewsletter?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
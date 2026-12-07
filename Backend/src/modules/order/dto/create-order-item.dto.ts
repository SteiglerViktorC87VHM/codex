import {
  IsUUID,
  IsNumber,
  Min,
  IsPositive,
  IsString,
  IsNotEmpty,
} from 'class-validator';

export class CreateOrderItemDto {
  @IsUUID()
  product_id!: string; // A termék azonosítója

  // --- ÚJ MEZŐ: A terméknév a vásárlás pillanatában (Snapshot) ---
  @IsString()
  @IsNotEmpty()
  product_name!: string;

  @IsNumber()
  @Min(1)
  quantity!: number; // Mennyiség, legalább 1 darab

  @IsNumber()
  @IsPositive()
  unit_price!: number; // Az eladási ár
}

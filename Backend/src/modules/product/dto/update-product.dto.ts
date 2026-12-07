import { PartialType } from '@nestjs/mapped-types';
import { IsInt, IsOptional, Min, Max } from 'class-validator';
import { CreateProductDto } from './create-product.dto';

export class UpdateProductDto extends PartialType(CreateProductDto, {
  skipNullProperties: false,
}) {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  expectedStock?: number;
}

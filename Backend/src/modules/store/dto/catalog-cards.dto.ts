import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';

export class CatalogCardsDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  ids!: string[];
}

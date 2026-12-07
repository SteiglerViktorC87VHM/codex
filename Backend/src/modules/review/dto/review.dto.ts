import {
  IsInt,
  Min,
  Max,
  IsOptional,
  IsString,
  MaxLength,
  IsBoolean,
} from 'class-validator';

export class CreateReviewDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  comment?: string;
}

export class UpdateReviewDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  comment?: string;
}

export class StoreReplyReviewDto {
  @IsString()
  @MaxLength(2000)
  reply: string;
}

export class FlagReviewDto {
  @IsString()
  @MaxLength(500)
  reason: string;
}

export class ResolveFlagDto {
  @IsBoolean()
  deleteReview: boolean;
}

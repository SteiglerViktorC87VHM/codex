import { listPage } from '../../config/list-page';
import type { StoreActor } from '../store-team/store-access.service';
import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  ParseUUIDPipe,
  Header,
} from '@nestjs/common';
import { IsIn, IsOptional, IsUUID, isUUID } from 'class-validator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ReviewService } from './review.service';
import {
  CreateReviewDto,
  UpdateReviewDto,
  StoreReplyReviewDto,
  FlagReviewDto,
  ResolveFlagDto,
} from './dto/review.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';

class AdminReviewFilters {
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  onlyFlagged?: 'true' | 'false';

  @IsOptional()
  page?: string;

  @IsOptional()
  limit?: string;
}

@ApiTags('reviews')
@Controller('reviews')
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}

  // Publikus terméken lévő értékelések
  @Get('product/:productId')
  findByProduct(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query('verifiedOnly') verifiedOnly?: string,
  ) {
    return this.reviewService.findByProduct(productId, verifiedOnly === 'true');
  }

  @Get('public/store/:storeId')
  @Header('Cache-Control', 'no-store')
  findPublicStoreReviews(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('products') products?: string,
    @Query('reviews') reviews?: string,
    @Query('rating') rating?: string,
    @Query('verified') verified?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('ratings') ratings?: string,
    @Query('sort') sort?: string,
  ) {
    const ids = (value: string | undefined) => {
      if (value === undefined) return [];
      if (typeof value !== 'string' || value.length > 2000)
        throw new BadRequestException('Érvénytelen azonosítólista.');
      const list = [...new Set(value.split(','))];
      if (list.length > 40 || list.some((id) => !isUUID(id)))
        throw new BadRequestException('Érvénytelen azonosítólista.');
      return list;
    };
    if (
      rating !== undefined &&
      (typeof rating !== 'string' || !/^[1-5]$/.test(rating))
    )
      throw new BadRequestException('Az értékelés 1 és 5 közötti lehet.');
    if (
      ratings !== undefined &&
      (typeof ratings !== 'string' || !/^[1-5](,[1-5]){0,4}$/.test(ratings))
    )
      throw new BadRequestException('Érvénytelen csillagértékek.');
    if (
      sort !== undefined &&
      sort !== 'newest' &&
      sort !== 'oldest' &&
      sort !== 'highest' &&
      sort !== 'lowest'
    )
      throw new BadRequestException('Érvénytelen rendezési mód.');
    if (verified !== undefined && verified !== 'true' && verified !== 'false')
      throw new BadRequestException('Érvénytelen ellenőrzött vásárlás szűrő.');
    return this.reviewService.findPublicStoreReviews(
      storeId,
      listPage(page ?? '1', limit)!,
      {
        products: ids(products),
        reviews: ids(reviews),
        rating: rating ? Number(rating) : undefined,
        ratings: ratings
          ? [...new Set(ratings.split(',').map(Number))]
          : undefined,
        sort,
        verified: verified === 'true',
      },
    );
  }

  @Get('public/store/:storeId/summary')
  @Header('Cache-Control', 'no-store')
  getPublicStoreReviewSummary(
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    return this.reviewService.publicStoreSummary(storeId);
  }

  @Get('public/store/:storeId/products')
  @Header('Cache-Control', 'no-store')
  findPublicReviewProducts(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('search') search?: string,
  ) {
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 100)
    )
      throw new BadRequestException('Érvénytelen keresőkifejezés.');
    return this.reviewService.findPublicReviewProducts(storeId, search);
  }

  @Get('store/:storeId/eligible-products')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  eligibleStoreProducts(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user?: StoreActor },
    @Query('search') search?: string,
  ) {
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 100)
    ) {
      throw new BadRequestException('Érvénytelen keresőkifejezés.');
    }
    return this.reviewService.eligibleStoreReviewProducts(
      storeId,
      req.user,
      search,
    );
  }

  @Post('store/:storeId/product/:productId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  createVerifiedStoreReview(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateReviewDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.create(productId, dto, req.user, storeId);
  }

  // Új értékelés írása (bárki, aki be van lépve)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('product/:productId')
  create(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateReviewDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.create(productId, dto, req.user);
  }

  // Saját értékelés szerkesztése
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch(':reviewId')
  updateOwn(
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() dto: UpdateReviewDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.updateOwn(reviewId, dto, req.user);
  }

  // Értékelés törlése (csak saját szerző vagy ADMIN; store staff nem törölhet közvetlenül)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete(':reviewId')
  remove(
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.removeReview(reviewId, req.user);
  }

  // Bolt nézet: bolt értékeléseinek listázása (akár csak jelentettek)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @RequireStorePermission('canManageReviews')
  @Get('store/:storeId')
  findByStore(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('onlyFlagged') onlyFlagged: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Request() req?: { user?: StoreActor },
  ) {
    const pagination = listPage(page, limit);
    return pagination
      ? this.reviewService.findByStore(
          storeId,
          req?.user,
          onlyFlagged === 'true',
          pagination,
        )
      : this.reviewService.findByStore(
          storeId,
          req?.user,
          onlyFlagged === 'true',
        );
  }

  // Bolt nézet: hivatalos bolti válasz írása
  // A bolti jogosultságot ('canManageReviews') a ReviewService ellenőrzi a review.storeId alapján
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post(':reviewId/reply')
  replyAsStore(
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() dto: StoreReplyReviewDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.replyAsStore(reviewId, dto, req.user);
  }

  // Bolt nézet: értékelés jelentése moderációra az admin felé
  // A bolti jogosultságot ('canManageReviews') a ReviewService ellenőrzi a review.storeId alapján
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post(':reviewId/flag')
  flagReview(
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() dto: FlagReviewDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.flagReview(reviewId, dto, req.user);
  }

  // Platform ADMIN: összes / jelentett értékelés listázása
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Get('admin/all')
  @Header('Cache-Control', 'no-store')
  findAllForAdmin(@Query() filters: AdminReviewFilters) {
    const scope = {
      storeId: filters.storeId,
      onlyFlagged: filters.onlyFlagged === 'true',
    };
    const pagination = listPage(filters.page, filters.limit);
    return pagination
      ? this.reviewService.findAllForAdmin(scope, pagination)
      : this.reviewService.findAllForAdmin(scope);
  }

  // Platform ADMIN: jelentés elbírálása (törlés vagy elutasítás)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Post(':reviewId/resolve-flag')
  resolveFlag(
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() dto: ResolveFlagDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.reviewService.resolveFlag(reviewId, dto.deleteReview, req.user);
  }
}

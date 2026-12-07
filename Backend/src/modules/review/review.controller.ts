import { listPage } from '../../config/list-page';
import type { StoreActor } from '../store-team/store-access.service';
import {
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
import { IsIn, IsOptional, IsUUID } from 'class-validator';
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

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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CouponService } from './coupon.service';
import { CreateCouponDto } from './dto/create-coupon.dto';
import { UpdateCouponDto } from './dto/update-coupon.dto';
import { ValidateCouponDto } from './dto/validate-coupon.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MaintenanceGuard } from '../auth/guards/maintenance.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';

@ApiTags('coupon')
@Controller('coupon')
export class CouponController {
  constructor(private readonly couponService: CouponService) {}

  @UseGuards(MaintenanceGuard)
  @Header('Cache-Control', 'no-store')
  @Post('validate')
  async validate(@Body() dto: ValidateCouponDto) {
    const evalResult = await this.couponService.previewCoupon(
      dto.storeId,
      dto.code,
      dto.items,
    );
    return {
      valid: true,
      code: evalResult.coupon.code,
      discountType: evalResult.coupon.discountType,
      discountValue: Number(evalResult.coupon.discountValue),
      subtotal: evalResult.subtotal,
      eligibleSubtotal: evalResult.eligibleSubtotal,
      eligibleUnitsCount: evalResult.eligibleUnitsCount,
      discountAmount: evalResult.discountAmount,
      finalTotal: evalResult.finalTotal,
    };
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Get('store/:storeId')
  findAllByStore(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.couponService.findAllByStore(storeId, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Post('store/:storeId')
  create(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: CreateCouponDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.couponService.create(storeId, dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Patch(':couponId')
  update(
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @Query('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: UpdateCouponDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.couponService.update(storeId, couponId, dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Delete(':couponId')
  remove(
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @Query('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.couponService.remove(storeId, couponId, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Header('Cache-Control', 'no-store')
  @Get('admin/all')
  findAllForAdmin(
    @Request() req: { user?: StoreActor },
    @Query('storeId') storeId?: string,
  ) {
    return this.couponService.findAllForAdmin(storeId, req.user);
  }
}

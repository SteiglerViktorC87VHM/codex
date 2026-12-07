import type { StoreActor } from '../store-team/store-access.service';
import { listPage } from '../../config/list-page';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  ParseUUIDPipe,
  Request,
  UseGuards,
  BadRequestException,
  Header,
  Headers,
  Query,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';
import { MaintenanceGuard } from '../auth/guards/maintenance.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { issueGuestCheckoutToken } from './guest-checkout-token';

type OrderRequestActor = StoreActor & { sub?: string; id?: string };

@ApiTags('order')
@Controller('order')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  // --- NYILVÁNOS / VÁSÁRLÓI VÉGPONTOK (Nem kell StorePermissionGuard) ---
  @UseGuards(MaintenanceGuard, OptionalJwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Post('create-payment-intent')
  async createPaymentIntent(
    @Body('amount') amount: number,
    @Body('orderId') orderId: string,
    @Body('storeId') storeId: string,
    @Body('cartItems') cartItems?: any[],
    @Body('sessionId') sessionId?: string,
    @Request() req?: { user?: OrderRequestActor },
    @Body('guestCheckoutToken') guestCheckoutToken?: string,
  ) {
    if (!storeId)
      throw new BadRequestException(
        'Hiányzik a bolt azonosítója (storeId) a kérésből!',
      );
    // Ne alakítsuk át a jogosultsági hibát 400-ra, és ne adjunk vissza nyers szolgáltatói hibát.
    const paymentIntent = await this.orderService.createPaymentIntent(
      amount,
      orderId,
      storeId,
      cartItems || [],
      sessionId || '',
      req?.user,
      guestCheckoutToken,
    );
    return { clientSecret: paymentIntent.clientSecret };
  }

  @UseGuards(MaintenanceGuard, OptionalJwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Post()
  async create(
    @Body() createOrderDto: CreateOrderDto,
    @Request() req?: { user?: OrderRequestActor },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (typeof idempotencyKey !== 'string' || !idempotencyKey) {
      throw new BadRequestException('Hiányzik az Idempotency-Key fejléc!');
    }
    const order = await this.orderService.create(
      createOrderDto,
      req?.user,
      idempotencyKey,
    );
    if (
      order.paymentMethod === 'card' &&
      order.status === 'PENDING' &&
      !order.user_id
    ) {
      const createdAt =
        order.created_at == null
          ? undefined
          : new Date(order.created_at).getTime();
      if (
        createdAt !== undefined &&
        (!Number.isFinite(createdAt) ||
          createdAt + 30 * 60 * 1000 <= Date.now())
      )
        return order;
      // Csak a sikeres létrehozási válaszban, nem az entitásban vagy listázáskor.
      return {
        ...order,
        guestCheckoutToken: issueGuestCheckoutToken(
          order.id,
          order.store_id,
          order.created_at,
        ),
      };
    }
    return order;
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('my-orders')
  @Header('Cache-Control', 'no-store')
  findMyOrders(
    @Request() req: { user?: OrderRequestActor },
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const pagination = listPage(page, limit);
    return pagination
      ? this.orderService.findCustomerOrderPage(userId, pagination)
      : this.orderService.findOrdersByCustomer(userId);
  }

  // --- EGYEDI RENDELÉS LEKÉRÉSE (Vásárló vagy jogosult dolgozó) ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: OrderRequestActor },
  ) {
    // Ezt a Service-ben kezeljük, mert vagy a vásárlóé a rendelés, vagy egy bolti dolgozó nézi meg (storeId alapján)
    return this.orderService.findOne(id, req.user);
  }

  // =========================================================================
  // --- VÉDETT BOLTI VÉGPONTOK (Guard + Dekorátor!) ---
  // =========================================================================

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @RequireStorePermission('canManageOrders')
  @Get('store/:storeId')
  @Header('Cache-Control', 'no-store')
  findStoreOrders(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user?: OrderRequestActor },
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pagination = listPage(page, limit);
    if (pagination)
      return this.orderService.findStoreOrderPage(
        storeId,
        req.user,
        pagination,
      );
    return this.orderService.findOrdersByStore(storeId, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @RequireStorePermission('canManageOrders')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateOrderDto: UpdateOrderDto,
    @Request() req: { user?: OrderRequestActor },
    // Ne felejtsd: a frontendnek a Body-ban vagy a Query-ben kell küldenie a storeId-t a Guardnak!
  ) {
    return this.orderService.update(id, updateOrderDto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @RequireStorePermission('canManageOrders')
  @Header('Cache-Control', 'no-store')
  @Post(':id/reconcile-payment')
  reconcilePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: OrderRequestActor },
  ) {
    return this.orderService.reconcilePayment(id, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @RequireStorePermission('canManageOrders')
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: OrderRequestActor },
    // Ne felejtsd: a frontendnek a Query-ben (pl. ?storeId=...) kell küldenie a storeId-t a Guardnak!
  ) {
    return this.orderService.remove(id, req.user);
  }

  // --- GLOBÁLIS VÉGPONT: KIZÁRÓLAG SZUPERADMIN (Itt marad a RolesGuard) ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Get()
  findAll(@Request() req: { user?: OrderRequestActor }) {
    return this.orderService.findAll(req.user);
  }
}

import { BadRequestException } from '@nestjs/common';
import { BillingoProvider } from './providers/billingo.provider';
import { CouponService } from '../coupon/coupon.service';
import { Coupon } from '../coupon/entities/coupon.entity';
import { OrderService } from '../order/order.service';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';

// All external requests and persistence are mocked. Same suite before/after.
const storeId = 'store-a',
  orderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const customer = {
  name: 'Test',
  email: 'test@example.invalid',
  city: 'Pécs',
  address: 'Test utca 1.',
  postCode: '7621',
};
const config = { apiKey: 'synthetic-key', blockId: 1 };
const line = (
  name: string,
  price: number | string,
  quantity: number,
  eligible?: number,
) => ({
  product_name: name,
  unit_price: price,
  quantity,
  ...(eligible === undefined ? {} : { invoiceEligibleUnits: eligible }),
});
const invoice = (
  items: any[],
  total: number | string,
  discount: number | string = 0,
  code: string | null = 'TEST',
) => ({
  id: orderId,
  paymentMethod: 'online_bankcard',
  items,
  total,
  discountAmount: discount,
  couponCode: code,
});
const response = (data: any) =>
  ({ ok: true, json: async () => data }) as Response;
const amount = (items: any[]) =>
  items.reduce(
    (sum, x) => sum + Math.round(x.unit_price * 100) * x.quantity,
    0,
  );
const row = (name: string, price: number, qty: number) => ({
  name,
  unit_price: price,
  unit_price_type: 'gross',
  quantity: qty,
  unit: 'db',
  vat: '27%',
});

describe('Discounted invoice payload (real Billingo adapter, mock fetch)', () => {
  let provider: BillingoProvider, fetchMock: jest.SpyInstance;
  beforeEach(() => {
    provider = new BillingoProvider();
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response({ id: 11 }))
      .mockResolvedValueOnce(response({ id: 42, invoice_number: 'TEST-42' }));
  });
  afterEach(() => jest.restoreAllMocks());
  const run = async (order: any) => {
    await provider.generateInvoice(order, customer, config);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.settings.order_number).toBe(orderId);
    expect(amount(body.items)).toBe(Math.round(Number(order.total) * 100));
    return body.items;
  };
  const blocked = async (order: any) => {
    await expect(
      provider.generateInvoice(order, customer, config),
    ).rejects.toMatchObject({ disposition: 'SAFE_TO_RETRY' });
    expect(fetchMock).not.toHaveBeenCalled();
  };
  it('ID-01 non-discounted legacy order still invoices original prices', async () => {
    expect(await run(invoice([line('A', '500.00', 2)], 1000, 0, null))).toEqual(
      [row('A', 500, 2)],
    );
  });
  it('ID-02 percentage discount allocated proportionally to eligible lines', async () => {
    expect(
      await run(
        invoice([line('A', 2000, 2, 2), line('B', 3000, 1, 1)], 6300, 700),
      ),
    ).toEqual([row('A', 1800, 2), row('B', 2700, 1)]);
  });
  it('ID-03 fixed discount allocated to eligible value', async () => {
    expect(
      await run(
        invoice([line('A', 1000, 1, 1), line('B', 3000, 1, 1)], 3500, 500),
      ),
    ).toEqual([row('A', 875, 1), row('B', 2625, 1)]);
  });
  it('ID-04 scoped discount does not change ineligible product price', async () => {
    expect(
      await run(
        invoice([line('A', 1000, 1, 0), line('B', 3000, 2, 2)], 6000, 1000),
      ),
    ).toEqual([row('A', 1000, 1), row('B', 2500, 2)]);
  });
  it('ID-05 nth eligible units split from full-price units', async () => {
    expect(
      await run(
        invoice([line('A', 1000, 3, 1), line('B', 2000, 2, 1)], 5500, 1500),
      ),
    ).toEqual([
      row('A', 1000, 2),
      row('A', 500, 1),
      row('B', 2000, 1),
      row('B', 1000, 1),
    ]);
  });
  it('ID-06 indivisible discount splits quantities by one cent', async () => {
    expect(await run(invoice([line('A', 100, 3, 3)], 299, 1))).toEqual([
      row('A', 99.66, 1),
      row('A', 99.67, 2),
    ]);
  });
  it('ID-07 largest remainder distributes exact cents across lines', async () => {
    expect(
      await run(
        invoice(
          [line('A', 100, 1, 1), line('B', 100, 1, 1), line('C', 100, 1, 1)],
          299,
          1,
        ),
      ),
    ).toEqual([row('A', 99.66, 1), row('B', 99.67, 1), row('C', 99.67, 1)]);
  });
  it('ID-08 tie allocation independent of persisted relation order', async () => {
    const items = await run(
      invoice(
        [line('C', 100, 1, 1), line('B', 100, 1, 1), line('A', 100, 1, 1)],
        299,
        1,
      ),
    );
    expect(items.find((x: any) => x.name === 'A').unit_price).toBe(99.66);
    expect(items.find((x: any) => x.name === 'C').unit_price).toBe(99.67);
  });
  it('ID-09 decimal DB values and fractional gross units handled exactly', async () => {
    expect(
      await run(invoice([line('A', '100.25', 4, 4)], '400.00', '1.00')),
    ).toEqual([row('A', 100, 4)]);
  });
  it('ID-10 fully discounted eligible line remains in quantity snapshot', async () => {
    expect(
      await run(
        invoice([line('A', 100, 2, 2), line('B', 500, 1, 0)], 500, 200),
      ),
    ).toEqual([row('A', 0, 2), row('B', 500, 1)]);
  });
  it('ID-11 legacy discounted order without eligibility is blocked', async () =>
    blocked(invoice([line('A', 1000, 1)], 900, 100)));
  it.each([-1, 2, 0.5, null, '1'])(
    'ID-12 invalid eligibility %p blocks before fetch',
    async (eligible) =>
      blocked(invoice([line('A', 1000, 1, eligible as any)], 900, 100)),
  );
  it('ID-13 discount exceeding eligible base blocked', async () =>
    blocked(invoice([line('A', 100, 1, 1), line('B', 1000, 1, 0)], 900, 200)));
  it('ID-14 inconsistent persisted discount and total blocked', async () =>
    blocked(invoice([line('A', 1000, 1, 1)], 800, 100)));
  it('ID-15 unexplained total difference remains blocked', async () =>
    blocked(invoice([line('A', 1000, 1, 1)], 900, 0)));
  it('ID-16 missing coupon code with positive discount blocked', async () =>
    blocked(invoice([line('A', 1000, 1, 1)], 900, 100, null)));
  it('ID-17 zero-value order remains blocked', async () =>
    blocked(invoice([line('A', 1000, 1, 1)], 0, 1000)));
  it('ID-18 whole-HUF rounding difference not disguised as discount', async () =>
    blocked(invoice([line('A', '100.40', 1, 1)], 90, 10)));
  it('ID-19 no per-unit payload expansion for high quantity', async () => {
    const items = await run(
      invoice([line('A', 1, 1000000, 1000000)], 999999, 1),
    );
    expect(items).toHaveLength(2);
    expect(items.reduce((n: number, x: any) => n + x.quantity, 0)).toBe(
      1000000,
    );
  });
  it.each([-1, null, NaN, 100])(
    'ID-31 invalid or inconsistent recorded discount %p with unchanged total blocks issuance',
    async (discount) =>
      blocked(invoice([line('A', 1000, 1, 1)], 1000, discount as any)),
  );
});

const cart = (
  productId: string,
  unitPrice: number,
  quantity: number,
  categoryId: string | null = null,
) => ({ productId, unitPrice, quantity, categoryId });
const product = (id: string, price: number, categoryId: string | null) => ({
  id,
  name: id,
  price,
  categoryId,
  storeId,
});
const products = [
  product('a', 1000, 'cat-a'),
  product('b', 2000, 'cat-b'),
  product('c', 3000, 'cat-a'),
];
const coupon = (patch: any = {}) => ({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  storeId,
  code: 'TEST',
  isActive: true,
  discountType: 'PERCENTAGE',
  discountValue: 50,
  scope: 'ALL_PRODUCTS',
  usedCount: 0,
  ...patch,
});

describe('Coupon scope snapshots (real coupon service, mock repositories)', () => {
  const repo = { findOne: jest.fn() },
    prodRepo = { find: jest.fn() },
    manager = {
      queryRunner: { isTransactionActive: true },
      getRepository: jest.fn(),
      increment: jest.fn(),
    };
  let service: CouponService;
  beforeEach(() => {
    jest.resetAllMocks();
    repo.findOne.mockResolvedValue(coupon());
    prodRepo.find.mockResolvedValue(products);
    manager.getRepository.mockImplementation((e) =>
      e === Coupon ? repo : prodRepo,
    );
    manager.increment.mockResolvedValue({ affected: 1 });
    service = new CouponService(
      repo as any,
      prodRepo as any,
      {} as any,
      {} as any,
    );
  });
  const evaluate = (items: any[], patch: any = {}) => {
    repo.findOne.mockResolvedValue(coupon(patch));
    return service.evaluateCoupon(
      storeId,
      'TEST',
      items.reduce((s, x) => s + x.unitPrice * x.quantity, 0),
      items,
    );
  };
  it('ID-20 all product eligibility recorded in original line order', async () => {
    expect(
      await evaluate([cart('a', 1000, 3), cart('b', 2000, 2)]),
    ).toMatchObject({
      eligibleUnitsByItem: [3, 2],
      eligibleUnitsCount: 5,
      discountAmount: 3500,
    });
  });
  it('ID-21 category scope excludes unrelated lines', async () => {
    expect(
      await evaluate(
        [cart('a', 1000, 2), cart('b', 2000, 2), cart('c', 3000, 1)],
        { scope: 'CATEGORY', categoryId: 'cat-a' },
      ),
    ).toMatchObject({ eligibleUnitsByItem: [2, 0, 1], discountAmount: 2500 });
  });
  it('ID-22 specific products and repeated product lines stay distinct', async () => {
    expect(
      await evaluate(
        [cart('a', 1000, 1), cart('b', 2000, 2), cart('a', 1000, 2)],
        { scope: 'SPECIFIC_PRODUCTS', productIds: ['a'], everyNthItem: 2 },
      ),
    ).toMatchObject({
      eligibleUnitsByItem: [0, 0, 1],
      eligibleUnitsCount: 1,
      discountAmount: 500,
    });
  });
  it('ID-23 nth scope continues across eligible lines only', async () => {
    expect(
      await evaluate(
        [cart('a', 1000, 1), cart('b', 2000, 10), cart('c', 3000, 3)],
        { scope: 'CATEGORY', categoryId: 'cat-a', everyNthItem: 2 },
      ),
    ).toMatchObject({
      eligibleUnitsByItem: [0, 0, 2],
      eligibleUnitsCount: 2,
      discountAmount: 3000,
    });
  });
  it('ID-24 maximum percentage discount leaves original scope snapshot', async () => {
    expect(
      await evaluate([cart('a', 1000, 3), cart('b', 2000, 2)], {
        maxDiscountAmount: 500,
      }),
    ).toMatchObject({ eligibleUnitsByItem: [3, 2], discountAmount: 500 });
  });
  it('ID-25 fixed discount capped at eligible subtotal', async () => {
    expect(
      await evaluate([cart('a', 1000, 1), cart('b', 2000, 1)], {
        scope: 'SPECIFIC_PRODUCTS',
        productIds: ['a'],
        discountType: 'FIXED',
        discountValue: 2000,
      }),
    ).toMatchObject({
      eligibleUnitsByItem: [1, 0],
      discountAmount: 1000,
      finalTotal: 2000,
    });
  });
  it('ID-26 consume returns exact snapshot in same transaction', async () => {
    expect(
      await service.consumeCouponInTransaction(
        storeId,
        'TEST',
        3000,
        [cart('a', 1000, 1), cart('b', 2000, 1)],
        manager as any,
      ),
    ).toMatchObject({ eligibleUnitsByItem: [1, 1], discountAmount: 1500 });
    expect(manager.increment).toHaveBeenCalledWith(
      Coupon,
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', storeId },
      'usedCount',
      1,
    );
  });
  it('ID-27 no eligible nth units is still rejected', async () => {
    await expect(
      evaluate([cart('a', 1000, 1)], { everyNthItem: 2 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Checkout persistence (real order and coupon services, mock DB)', () => {
  const repo = { findOne: jest.fn() },
    prodRepo = { find: jest.fn() },
    manager = {
      queryRunner: { isTransactionActive: true },
      getRepository: jest.fn(),
      increment: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };
  const db = { transaction: jest.fn() },
    stock = { validateStockAndHandle: jest.fn() },
    mail = { sendOrderConfirmation: jest.fn() },
    notify = { sendStoreAlert: jest.fn() };
  let service: OrderService, coupons: CouponService;
  const dto = () => ({
    store_id: storeId,
    customerName: customer.name,
    customerEmail: customer.email,
    city: customer.city,
    address: customer.address,
    shippingZip: customer.postCode,
    phone: '123456',
    paymentMethod: 'cash',
    couponCode: 'TEST',
    total: 1,
    items: [
      {
        product_id: 'a',
        product_name: 'forged',
        unit_price: 1,
        quantity: 2,
        invoiceEligibleUnits: 999,
      },
      {
        product_id: 'b',
        product_name: 'forged',
        unit_price: 1,
        quantity: 1,
        invoiceEligibleUnits: 999,
      },
    ],
  });
  beforeEach(() => {
    jest.resetAllMocks();
    repo.findOne.mockResolvedValue(
      coupon({ scope: 'CATEGORY', categoryId: 'cat-a' }),
    );
    prodRepo.find.mockResolvedValue(products);
    manager.getRepository.mockImplementation((e) =>
      e === Coupon ? repo : prodRepo,
    );
    manager.increment.mockResolvedValue({ affected: 1 });
    manager.findOne.mockImplementation(async (e, opts) =>
      e === Product ? products.find((p) => p.id === opts.where.id) : null,
    );
    manager.create.mockImplementation((_e, data) => data);
    manager.save.mockImplementation(async (data) => ({ ...data, id: orderId }));
    db.transaction.mockImplementation(async (cb) => cb(manager));
    stock.validateStockAndHandle.mockResolvedValue(undefined);
    mail.sendOrderConfirmation.mockResolvedValue(undefined);
    notify.sendStoreAlert.mockResolvedValue(undefined);
    coupons = new CouponService(
      repo as any,
      prodRepo as any,
      {} as any,
      {} as any,
    );
    service = new OrderService(
      {} as any,
      {} as any,
      mail as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      stock as any,
      {} as any,
      notify as any,
      coupons,
      {} as any,
    );
  });
  it('ID-28 server eligibility and price stored with order, not client input', async () => {
    const saved = await service.create(dto() as any);
    expect(saved).toMatchObject({
      total: 3000,
      discountAmount: 1000,
      items: [
        {
          product_name: 'a',
          unit_price: 1000,
          quantity: 2,
          invoiceEligibleUnits: 2,
        },
        {
          product_name: 'b',
          unit_price: 2000,
          quantity: 1,
          invoiceEligibleUnits: 0,
        },
      ],
    });
    expect(manager.create).toHaveBeenCalledWith(
      Order,
      expect.objectContaining({ items: saved.items }),
    );
  });
  it('ID-29 invalid coupon snapshot fails before saving or notifying', async () => {
    jest
      .spyOn(coupons, 'consumeCouponInTransaction')
      .mockResolvedValue({
        couponCode: 'TEST',
        discountAmount: 100,
        finalTotal: 3900,
        eligibleUnitsByItem: [3, 0],
      } as any);
    await expect(service.create(dto() as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(manager.save).not.toHaveBeenCalled();
    expect(notify.sendStoreAlert).not.toHaveBeenCalled();
  });
  it('ID-30 no coupon does not accept injected eligibility', async () => {
    const data = dto();
    delete (data as any).couponCode;
    const saved = await service.create(data as any);
    expect(saved.total).toBe(4000);
    for (const item of saved.items)
      expect(item).not.toHaveProperty('invoiceEligibleUnits');
  });
});

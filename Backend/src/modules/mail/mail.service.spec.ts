import type { MailerService } from '@nestjs-modules/mailer';
import type { Order } from '../order/entities/order.entity';
import { MailService } from './mail.service';

describe('Outbound mail contracts', () => {
  const address = 'verified-recipient@example.test';

  function mail() {
    const sendMail = jest.fn().mockResolvedValue(undefined);
    return {
      service: new MailService({ sendMail } as unknown as MailerService),
      sendMail,
    };
  }

  it('keeps contact messages addressed to the store with the visitor as reply-to', async () => {
    const { service, sendMail } = mail();
    await service.sendStoreContact(address, 'Example shop', {
      name: 'Visitor',
      email: 'visitor@example.test',
      message: 'Please confirm your opening time.',
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: address,
        replyTo: 'visitor@example.test',
        text: expect.stringContaining('Please confirm your opening time.'),
      }),
    );
  });

  it('surfaces delivery failures for password and email verification flows', async () => {
    const { service, sendMail } = mail();
    const failure = new Error('synthetic SMTP failure');
    sendMail.mockRejectedValue(failure);
    await expect(
      service.sendPasswordReset(address, 'https://shop.example.test/reset'),
    ).rejects.toBe(failure);
    await expect(
      service.sendExternalVerification(address, '01234567'),
    ).rejects.toBe(failure);
    expect(sendMail.mock.calls.map(([options]) => options.to)).toEqual([
      address,
      address,
    ]);
  });

  it('sends the order snapshot and hides SMTP errors from the checkout caller', async () => {
    const { service, sendMail } = mail();
    sendMail.mockRejectedValue(new Error('synthetic private gateway error'));
    const log = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const order = {
      id: 'local-order',
      total: 1300,
      items: [
        { product_name: 'Historical product', quantity: 2, unit_price: 650 },
      ],
    } as Order;
    try {
      await expect(
        service.sendOrderConfirmation(address, 'Buyer', order),
      ).resolves.toBeUndefined();
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: address,
          context: {
            customerName: 'Buyer',
            trackingNumber: order.id,
            totalPrice: 1300,
            items: [{ name: 'Historical product', quantity: 2, price: 650 }],
          },
        }),
      );
      expect(log).toHaveBeenCalledWith(
        'A rendelés visszaigazoló e-mail küldése sikertelen.',
      );
    } finally {
      log.mockRestore();
    }
  });
});

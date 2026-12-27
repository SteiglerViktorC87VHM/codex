import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Store } from '../store/entities/store.entity';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { User } from '../user/entities/user.entity';
import { Role } from '../user/enum/role.enum';
import { Notification } from './notification.entity';
import { NotificationService } from './notification.service';

describe('Notification inbox isolation', () => {
  const user = 'fixture-buyer';
  const store = 'fixture-shop';
  const repo = {
    findAndCount: jest.fn(),
    countBy: jest.fn(),
    delete: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    query: jest.fn(),
  };
  const recipients = { findAndCount: jest.fn(), findOne: jest.fn() };
  let inbox: NotificationService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        NotificationService,
        { provide: getRepositoryToken(Notification), useValue: repo },
        { provide: getRepositoryToken(Store), useValue: {} },
        { provide: getRepositoryToken(User), useValue: recipients },
        { provide: SystemSettingsService, useValue: {} },
        { provide: AuditLogService, useValue: {} },
      ],
    }).compile();
    inbox = module.get(NotificationService);
  });

  it('counts unread notices across pages with the same actor and store scope', async () => {
    const items = [{ id: 'notice-3' }, { id: 'notice-4' }];
    repo.findAndCount
      .mockResolvedValueOnce([items, 7])
      .mockResolvedValueOnce([[], 7]);
    repo.countBy.mockResolvedValue(5);
    expect(await inbox.findPageByUser(user, 2, 2, store)).toEqual({
      items,
      total: 7,
      unreadCount: 5,
      nextOffset: 4,
    });
    expect(repo.findAndCount).toHaveBeenCalledWith({
      where: { user_id: user, store_id: store },
      skip: 2,
      take: 2,
      order: { created_at: 'DESC', id: 'DESC' },
    });
    expect(repo.countBy).toHaveBeenCalledWith({
      user_id: user,
      store_id: store,
      is_read: false,
    });
    expect(await inbox.findPageByUser(user, 8, 2, store)).toEqual({
      items: [],
      total: 7,
      unreadCount: 5,
      nextOffset: null,
    });
  });

  it('rejects unusable recipient searches before reading the account directory', async () => {
    const page = { page: 1, limit: 10, offset: 0 };
    await expect(
      inbox.listRecipientOptions('USER', ['invalid'], page),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      inbox.listRecipientOptions('USER', 'x'.repeat(121), page),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(recipients.findAndCount).not.toHaveBeenCalled();
  });

  it('exposes only the selected directory fields and uses email for an unnamed recipient', async () => {
    recipients.findAndCount.mockResolvedValue([
      [
        {
          id: user,
          username: null,
          email: 'fixture@example.test',
          password: 'internal fixture',
        },
      ],
      1,
    ]);
    expect(
      await inbox.listRecipientOptions('USER', 'fixture', {
        page: 1,
        limit: 10,
        offset: 0,
      }),
    ).toEqual({
      items: [
        {
          id: user,
          name: 'fixture@example.test',
          detail: 'fixture@example.test',
        },
      ],
      total: 1,
      page: 1,
      limit: 10,
    });
  });

  it('never retries deletion without the user predicate when a notification is not found', async () => {
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(
      inbox.removeForUser('someone-elses-notice', user),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.delete.mock.calls).toEqual([
      [{ id: 'someone-elses-notice', user_id: user }],
    ]);
  });

  it('respects order updates opt-out without suppressing payment error notices', async () => {
    recipients.findOne.mockResolvedValue({
      preferences: { email_order_updates: false },
    });
    const notice = {
      user_id: user,
      store_id: store,
      message: 'Payment failed',
    };
    repo.create.mockReturnValue(notice);
    repo.save.mockResolvedValue(notice);
    await expect(
      inbox.sendToUser(user, 'Order dispatched', store, 'ORDER_STATUS'),
    ).resolves.toBeNull();
    expect(repo.create).not.toHaveBeenCalled();
    await expect(
      inbox.sendToUser(user, notice.message, store, 'PAYMENT_ERROR'),
    ).resolves.toEqual(notice);
    expect(repo.create).toHaveBeenCalledWith(notice);
    expect(recipients.findOne).toHaveBeenCalledTimes(1);
  });

  it('surfaces a failed delivery rather than returning a delivered notification', async () => {
    const notice = {
      user_id: user,
      store_id: store,
      message: 'Order dispatched',
    };
    recipients.findOne.mockResolvedValue({ preferences: null });
    repo.create.mockReturnValue(notice);
    repo.save.mockRejectedValue(new Error('Fixture database unavailable'));
    await expect(
      inbox.sendToUser(user, notice.message, store, 'ORDER_STATUS'),
    ).rejects.toThrow('Fixture database unavailable');
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['OWNERS', Role.STORE_OWNER],
    ['CUSTOMERS', Role.USER],
    ['ALL', null],
  ] as const)(
    'reports the persisted recipient count for %s',
    async (audience, role) => {
      repo.query.mockResolvedValue([{ count: 2 }]);
      await expect(
        inbox.sendBroadcast(audience, 'Fixture offer'),
      ).resolves.toEqual({
        count: 2,
        success: true,
      });
      expect(repo.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE $1::text IS NULL OR role::text = $1'),
        [role, 'Fixture offer'],
      );
    },
  );

  it('rejects invalid bulk recipients before attempting a write', async () => {
    await expect(
      inbox.sendToStores(['not-a-store-id'], 'Fixture offer'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      inbox.sendToUsers([''], 'Fixture offer'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.query).not.toHaveBeenCalled();
  });
});

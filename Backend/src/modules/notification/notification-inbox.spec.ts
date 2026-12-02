import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Store } from '../store/entities/store.entity';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { User } from '../user/entities/user.entity';
import { Notification } from './notification.entity';
import { NotificationService } from './notification.service';

describe('Notification inbox isolation', () => {
  const user = 'fixture-buyer';
  const store = 'fixture-shop';
  const repo = { findAndCount: jest.fn(), countBy: jest.fn(), delete: jest.fn() };
  let inbox: NotificationService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        NotificationService,
        { provide: getRepositoryToken(Notification), useValue: repo },
        { provide: getRepositoryToken(Store), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: SystemSettingsService, useValue: {} },
        { provide: AuditLogService, useValue: {} },
      ],
    }).compile();
    inbox = module.get(NotificationService);
  });

  it('counts unread notices across pages with the same actor and store scope', async () => {
    const items = [{ id: 'notice-3' }, { id: 'notice-4' }];
    repo.findAndCount.mockResolvedValueOnce([items, 7]).mockResolvedValueOnce([[], 7]);
    repo.countBy.mockResolvedValue(5);
    expect(await inbox.findPageByUser(user, 2, 2, store)).toEqual({ items, total: 7, unreadCount: 5, nextOffset: 4 });
    expect(repo.findAndCount).toHaveBeenCalledWith({
      where: { user_id: user, store_id: store }, skip: 2, take: 2,
      order: { created_at: 'DESC', id: 'DESC' },
    });
    expect(repo.countBy).toHaveBeenCalledWith({ user_id: user, store_id: store, is_read: false });
    expect(await inbox.findPageByUser(user, 8, 2, store)).toEqual({ items: [], total: 7, unreadCount: 5, nextOffset: null });
  });

  it('never retries deletion without the user predicate when a notification is not found', async () => {
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(inbox.removeForUser('someone-elses-notice', user)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.delete.mock.calls).toEqual([[{ id: 'someone-elses-notice', user_id: user }]]);
  });
});

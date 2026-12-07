import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PageService } from './page.service';
import { ComponentService } from '../component/component.service';

// Real services, in-memory repository doubles; no Nest bootstrap or database.
describe('Page and Store Builder tenant isolation (mock persistence)', () => {
  const owner = { userId: 'owner-a', role: 'store_owner' };
  const admin = { userId: 'admin-a', role: 'admin' };
  const foreign = { userId: 'owner-b', role: 'store_owner' };
  const storeA = { id: 'store-a', owner: { id: owner.userId } };
  const storeB = { id: 'store-b', owner: { id: foreign.userId } };
  const storeC = { id: 'store-c', owner: { id: owner.userId } };
  const pageA = {
    id: 'page-a',
    storeId: storeA.id,
    store: storeA,
    title: 'Home',
  };
  const pageB = {
    id: 'page-b',
    storeId: storeB.id,
    store: storeB,
    title: 'Other',
  };
  const pageC = {
    id: 'page-c',
    storeId: storeC.id,
    store: storeC,
    title: 'Other own page',
  };
  const component = {
    id: 'comp-a',
    pageId: pageA.id,
    type: 'hero',
    config: {},
    order: 0,
  };
  const rows = [pageA, pageB, pageC];
  const pageRepo = {
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const componentRepo = {
    manager: {
      transaction: async (work: (manager: unknown) => Promise<unknown>) =>
        work({
          findOne: (_entity: unknown, options: unknown) =>
            pageRepo.findOne(options),
          getRepository: () => componentRepo,
        }),
    },
    findOneBy: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const storeService = { findOne: jest.fn() };
  const cache = { del: jest.fn() };
  let pages: PageService;
  let components: ComponentService;
  const pageDto = { title: 'New page', slug: 'new-page', storeId: storeA.id };
  const componentDto = { type: 'hero', config: {}, order: 0, pageId: pageA.id };
  const noWrite = () => {
    for (const mock of [
      pageRepo.save,
      pageRepo.update,
      pageRepo.delete,
      componentRepo.save,
      componentRepo.update,
      componentRepo.delete,
      cache.del,
    ]) {
      expect(mock).not.toHaveBeenCalled();
    }
  };

  beforeEach(() => {
    jest.resetAllMocks();
    pageRepo.findOne.mockImplementation(
      async (opts: any) => rows.find((p) => p.id === opts.where.id) ?? null,
    );
    // TypeORM does not fetch a non-eager store relation via findOneBy.
    pageRepo.findOneBy.mockImplementation(async ({ id }: any) => {
      const p = rows.find((r) => r.id === id);
      if (!p) return null;
      const { store, ...publicPage } = p;
      return publicPage;
    });
    pageRepo.find.mockResolvedValue([]);
    pageRepo.save.mockImplementation(async (dto: any) => ({
      id: 'new-page',
      ...dto,
    }));
    pageRepo.update.mockResolvedValue({ affected: 1 });
    pageRepo.delete.mockResolvedValue({ affected: 1 });
    storeService.findOne.mockImplementation(
      async (id: string) =>
        [storeA, storeB, storeC].find((s) => s.id === id) ?? null,
    );
    componentRepo.findOneBy.mockImplementation(async ({ id }: any) =>
      id === component.id ? { ...component } : null,
    );
    componentRepo.create.mockImplementation((input: any) => input);
    componentRepo.save.mockImplementation(async (input: any) => input);
    componentRepo.update.mockResolvedValue({ affected: 1 });
    componentRepo.delete.mockResolvedValue({ affected: 1 });
    cache.del.mockResolvedValue(true);
    pages = new PageService(cache as any, pageRepo as any, storeService as any);
    components = new ComponentService(
      cache as any,
      componentRepo as any,
      pages,
    );
  });

  it('BLD-TEN-01: public page fetch does not expose owner relation', async () => {
    const result = await pages.findOne(pageA.id);
    expect(pageRepo.findOneBy).toHaveBeenCalledWith({ id: pageA.id });
    expect(result).not.toHaveProperty('store');
  });
  it('BLD-TEN-02: owner cannot move own page into foreign store', async () => {
    await expect(
      pages.update(pageA.id, { storeId: storeB.id }, owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noWrite();
  });
  it('BLD-TEN-03: owner cannot edit foreign page', async () => {
    await expect(
      pages.update(pageB.id, { title: 'changed' }, owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noWrite();
  });
  it('BLD-TEN-04: owner can update own page without moving it', async () => {
    await pages.update(pageA.id, { title: 'changed' }, owner);
    expect(pageRepo.update).toHaveBeenCalledWith(pageA.id, {
      title: 'changed',
    });
    expect(cache.del).toHaveBeenCalledWith(`/page/store/${storeA.id}`);
  });
  it('BLD-TEN-05: lowercase platform admin can create a page', async () => {
    await pages.create(pageDto, admin);
    expect(pageRepo.save).toHaveBeenCalledWith(pageDto);
  });
  it('BLD-TEN-06: lowercase platform admin can update and delete another owner page', async () => {
    await pages.update(pageB.id, { title: 'moderated' }, admin);
    await pages.remove(pageB.id, admin);
    expect(pageRepo.update).toHaveBeenCalledWith(pageB.id, {
      title: 'moderated',
    });
    expect(pageRepo.delete).toHaveBeenCalledWith(pageB.id);
  });
  it('BLD-TEN-07: owner can move page between own stores; both cache keys invalidated', async () => {
    await pages.update(pageA.id, { storeId: storeC.id }, owner);
    expect(pageRepo.update).toHaveBeenCalledWith(pageA.id, {
      storeId: storeC.id,
    });
    expect(cache.del).toHaveBeenCalledWith(`/page/store/${storeA.id}`);
    expect(cache.del).toHaveBeenCalledWith(`/page/store/${storeC.id}`);
  });
  it('BLD-TEN-08: owner list combines real owner ID and requested store filter', async () => {
    await pages.findAll(owner, { storeId: storeB.id, search: 'Home' });
    const where = pageRepo.find.mock.calls[0][0].where;
    expect(where).toHaveLength(2);
    for (const branch of where)
      expect(branch).toMatchObject({
        storeId: storeB.id,
        store: { owner: { id: owner.userId } },
      });
  });
  it('BLD-TEN-09: lowercase admin list is not restricted to own stores', async () => {
    await pages.findAll(admin, { storeId: storeB.id });
    expect(pageRepo.find).toHaveBeenCalledWith({
      where: { storeId: storeB.id },
    });
  });
  it('BLD-TEN-10: missing identity cannot obtain global protected page list', async () => {
    await expect(pages.findAll(undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(pageRepo.find).not.toHaveBeenCalled();
  });
  it('BLD-TEN-11: owner can sync components with actual relation loading', async () => {
    await components.syncByPage(pageA.id, [componentDto], owner);
    expect(pageRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: pageA.id },
        relations: ['store', 'store.owner'],
      }),
    );
    expect(componentRepo.delete).toHaveBeenCalledWith({ pageId: pageA.id });
    expect(componentRepo.save).toHaveBeenCalled();
    expect(cache.del).toHaveBeenCalledWith(`/component/page/${pageA.id}`);
  });
  it('BLD-TEN-12: foreign page sync fails before delete or save', async () => {
    await expect(
      components.syncByPage(pageB.id, [], owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noWrite();
  });
  it('BLD-TEN-13: owner can create and edit own component', async () => {
    await components.create(componentDto, owner);
    await components.update(component.id, { order: 2 }, owner);
    expect(componentRepo.save).toHaveBeenCalledWith(componentDto);
    expect(componentRepo.update).toHaveBeenCalledWith(component.id, {
      order: 2,
    });
  });
  it('BLD-TEN-14: owner can delete own component', async () => {
    await components.remove(component.id, owner);
    expect(componentRepo.delete).toHaveBeenCalledWith(component.id);
  });
  it('BLD-TEN-15: foreign destination component move is denied even with source owner relation available', async () => {
    // Also supply relations for the old lookup path to isolate the missing destination check.
    pageRepo.findOneBy.mockImplementation(
      async ({ id }: any) => rows.find((p) => p.id === id) ?? null,
    );
    await expect(
      components.update(component.id, { pageId: pageB.id }, owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noWrite();
  });
  it('BLD-TEN-16: authorized move between own pages invalidates both cache entries', async () => {
    await components.update(component.id, { pageId: pageC.id }, owner);
    expect(componentRepo.update).toHaveBeenCalledWith(component.id, {
      pageId: pageC.id,
    });
    expect(cache.del).toHaveBeenCalledWith(`/component/page/${pageA.id}`);
    expect(cache.del).toHaveBeenCalledWith(`/component/page/${pageC.id}`);
  });
  it('BLD-TEN-17: missing destination page rejects component move before mutation', async () => {
    await expect(
      components.update(component.id, { pageId: 'missing' }, owner),
    ).rejects.toBeInstanceOf(NotFoundException);
    noWrite();
  });
  it('BLD-TEN-18: null target store cannot be written', async () => {
    await expect(
      pages.update(pageA.id, { storeId: null } as any, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrite();
  });
  it('BLD-TEN-19: foreign component source cannot be moved to own page', async () => {
    await expect(
      components.update(component.id, { pageId: pageB.id }, foreign),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noWrite();
  });
  it('BLD-TEN-20: admin can move components across stores', async () => {
    await components.update(component.id, { pageId: pageB.id }, admin);
    expect(componentRepo.update).toHaveBeenCalledWith(component.id, {
      pageId: pageB.id,
    });
    expect(cache.del).toHaveBeenCalledWith(`/component/page/${pageA.id}`);
    expect(cache.del).toHaveBeenCalledWith(`/component/page/${pageB.id}`);
  });
});

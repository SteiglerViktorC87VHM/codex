
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { ComponentService } from './component.service';
import { Component } from './entities/component.entity';
import { PageService } from '../page/page.service';
import { Role } from '../user/enum/role.enum';

describe('ComponentService', () => {
  let service: ComponentService;

  const pageId = 'page-1';
  const cacheKey = `/component/page/${pageId}`;

  const transaction = jest.fn();
  const componentRepo = {
    manager: { transaction },
    find: jest.fn(),
    findOneBy: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  const pageServiceMock = {
    findOne: jest.fn(),
  };

  const cacheMock = {
    del: jest.fn(),
  };

  const owner = {
    userId: 'owner-1',
    role: Role.STORE_OWNER,
  };

  const foreignUser = {
    userId: 'owner-2',
    role: Role.STORE_OWNER,
  };

  const testPage = {
    id: pageId,
    store: {
      id: 'store-1',
      owner: {
        id: owner.userId,
      },
    },
  };

  const testComponent = {
    id: 'component-1',
    type: 'hero',
    order: 0,
    pageId,
    config: {
      content: {
        title: 'Welcome',
      },
      styles: {
        backgroundColor: '#ffffff',
      },
      children: [],
    },
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          ComponentService,
          {
            provide: getRepositoryToken(Component),
            useValue: componentRepo,
          },
          {
            provide: PageService,
            useValue: pageServiceMock,
          },
          {
            provide: CACHE_MANAGER,
            useValue: cacheMock,
          },
        ],
      }).compile();

    service = module.get<ComponentService>(
      ComponentService,
    );

    pageServiceMock.findOne.mockResolvedValue(testPage);
    transaction.mockImplementation(async work => work({
      findOne: jest.fn((_entity, options) => options.relations
        ? pageServiceMock.findOne(options.where.id, true) : Promise.resolve(testPage)),
      getRepository: () => componentRepo,
    }));

    componentRepo.create.mockImplementation(
      (data) => data,
    );

    componentRepo.save.mockImplementation(
      async (data) => data,
    );

    componentRepo.delete.mockResolvedValue({
      affected: 1,
    });

    cacheMock.del.mockResolvedValue(true);
  });

  it('UT-BLD-01: should retrieve components in display order', async () => {
    componentRepo.find.mockResolvedValue([
      testComponent,
    ]);

    const result = await service.findAllByPage(pageId);

    expect(componentRepo.find).toHaveBeenCalledWith({
      where: { pageId },
      order: { order: 'ASC' },
    });

    expect(result).toEqual([testComponent]);
  });

  it('UT-BLD-02: should reject a nonexistent component', async () => {
    componentRepo.findOneBy.mockResolvedValue(null);

    await expect(
      service.findOne('unknown-component'),
    ).rejects.toThrow(NotFoundException);
  });

  it.each([
    { type: 'TEXT', order: '0' },
    { type: 'EMPTY_BOX', config: { children: [null] } },
    { type: 'EMPTY_BOX', config: { children: [{ id: 'child', type: ' ' }] } },
  ])('rejects invalid bulk input before a transaction or cache invalidation', async component => {
    await expect(service.syncByPage(pageId, [component], owner)).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
    expect(cacheMock.del).not.toHaveBeenCalled();
  });

  it('UT-BLD-03: should synchronize components and preserve their configuration', async () => {
    const input = [
      {
        type: 'hero',
        order: 0,
        config: {
          content: { title: 'New title' },
          styles: { color: '#123456' },
          children: [],
        },
      },
      {
        type: 'product-grid',
        order: 1,
        config: {
          content: { columns: 4 },
          styles: {},
          children: [],
        },
      },
    ];

    const expected = input.map((component) => ({
      ...component,
      pageId,
    }));

    const result = await service.syncByPage(
      pageId,
      input,
      owner,
    );

    expect(componentRepo.delete)
      .toHaveBeenCalledWith({ pageId });

    expect(componentRepo.create)
      .toHaveBeenCalledWith(expected);

    expect(componentRepo.save)
      .toHaveBeenCalledWith(expected);

    expect(cacheMock.del)
      .toHaveBeenCalledWith(cacheKey);

    expect(result).toEqual(expected);

    expect(
      componentRepo.delete.mock.invocationCallOrder[0],
    ).toBeLessThan(
      componentRepo.save.mock.invocationCallOrder[0],
    );

    expect(
      componentRepo.save.mock.invocationCallOrder[0],
    ).toBeLessThan(
      cacheMock.del.mock.invocationCallOrder[0],
    );
  });

  it('UT-BLD-04: should normalize missing component configuration', async () => {
    const input = [
      {
        type: 'text',
        content: {
          text: 'Example',
        },
      },
      {
        type: 'hero',
      },
    ];

    const result = await service.syncByPage(
      pageId,
      input,
      owner,
    );

    expect(result).toEqual([
      {
        type: 'text',
        order: 0,
        pageId,
        config: {
          content: {
            text: 'Example',
          },
          styles: {},
          children: [],
        },
      },
      {
        type: 'hero',
        order: 0,
        pageId,
        config: {
          content: {},
          styles: {},
          children: [],
        },
      },
    ]);
  });

  it('UT-BLD-05: should support clearing all page components', async () => {
    const result = await service.syncByPage(
      pageId,
      [],
      owner,
    );

    expect(componentRepo.delete)
      .toHaveBeenCalledWith({ pageId });

    expect(componentRepo.save)
      .toHaveBeenCalledWith([]);

    expect(cacheMock.del)
      .toHaveBeenCalledWith(cacheKey);

    expect(result).toEqual([]);
  });

  it('UT-BLD-06: should reject synchronization by a foreign store owner', async () => {
    await expect(
      service.syncByPage(
        pageId,
        [testComponent],
        foreignUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(componentRepo.delete)
      .not.toHaveBeenCalled();

    expect(componentRepo.create)
      .not.toHaveBeenCalled();

    expect(componentRepo.save)
      .not.toHaveBeenCalled();

    expect(cacheMock.del)
      .not.toHaveBeenCalled();
  });

  it('UT-BLD-07: should reject synchronization of a nonexistent page', async () => {
    pageServiceMock.findOne.mockRejectedValue(
      new NotFoundException(),
    );

    await expect(
      service.syncByPage(
        'unknown-page',
        [testComponent],
        owner,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(componentRepo.delete)
      .not.toHaveBeenCalled();

    expect(componentRepo.save)
      .not.toHaveBeenCalled();

    expect(cacheMock.del)
      .not.toHaveBeenCalled();
  });

  it.each([
    ['UT-BLD-08', 'admin'],
    ['UT-BLD-09', 'ADMIN'],
  ])(
    '%s: should allow synchronization with admin role %s',
    async (_, role) => {
      const result = await service.syncByPage(
        pageId,
        [],
        {
          userId: 'admin-1',
          role,
        },
      );

      expect(result).toEqual([]);

      expect(componentRepo.delete)
        .toHaveBeenCalledWith({ pageId });

      expect(cacheMock.del)
        .toHaveBeenCalledWith(cacheKey);
    },
  );

  it('UT-BLD-10: should propagate persistence errors without invalidating the cache', async () => {
    componentRepo.save.mockRejectedValue(
      new Error('Database write failed'),
    );

    await expect(
      service.syncByPage(
        pageId,
        [testComponent],
        owner,
      ),
    ).rejects.toThrow('Database write failed');

    expect(componentRepo.delete)
      .toHaveBeenCalledWith({ pageId });

    expect(cacheMock.del)
      .not.toHaveBeenCalled();
  });

  it('UT-BLD-11: should update a component and invalidate its page cache', async () => {
    const updatedConfig = {
      content: {
        title: 'Updated title',
      },
    };

    const updatedComponent = {
      ...testComponent,
      config: updatedConfig,
    };

    componentRepo.findOneBy
      .mockResolvedValueOnce(testComponent)
      .mockResolvedValueOnce(updatedComponent);

    const result = await service.update(
      testComponent.id,
      { config: updatedConfig },
      owner,
    );

    expect(componentRepo.update)
      .toHaveBeenCalledWith(
        testComponent.id,
        { config: updatedConfig },
      );

    expect(cacheMock.del)
      .toHaveBeenCalledWith(cacheKey);

    expect(result).toEqual(updatedComponent);
  });

  it('UT-BLD-12: should allow a global administrator to create a component', async () => {
    const dto = {
      type: 'hero',
      order: 0,
      pageId,
      config: {},
    };

    const administrator = {
      userId: 'admin-1',
      role: Role.ADMIN,
    };

    const result = await service.create(
      dto,
      administrator,
    );

    expect(componentRepo.save)
      .toHaveBeenCalledWith(dto);

    expect(cacheMock.del)
      .toHaveBeenCalledWith(cacheKey);

    expect(result).toEqual(dto);
  });

  // ==========================================
  // BUG-001 - További regressziós tesztek
  // ==========================================

  it('UT-BLD-13: should allow an administrator to update a component', async () => {
    componentRepo.findOneBy.mockResolvedValue(
      testComponent,
    );

    const dto = {
      config: {
        content: {
          title: 'Admin update',
        },
      },
    };

    await service.update(
      testComponent.id,
      dto,
      {
        userId: 'admin-1',
        role: Role.ADMIN,
      },
    );

    expect(componentRepo.update)
      .toHaveBeenCalledWith(
        testComponent.id,
        dto,
      );

    expect(cacheMock.del)
      .toHaveBeenCalledWith(cacheKey);
  });

  it('UT-BLD-14: should allow an administrator to remove a component', async () => {
    componentRepo.findOneBy.mockResolvedValue(
      testComponent,
    );

    const result = await service.remove(
      testComponent.id,
      {
        userId: 'admin-1',
        role: Role.ADMIN,
      },
    );

    expect(componentRepo.delete)
      .toHaveBeenCalledWith(testComponent.id);

    expect(cacheMock.del)
      .toHaveBeenCalledWith(cacheKey);

    expect(result).toEqual({
      affected: 1,
    });
  });

  it('UT-BLD-15: should reject modification by a foreign store owner', async () => {
    componentRepo.findOneBy.mockResolvedValue(
      testComponent,
    );

    await expect(
      service.update(
        testComponent.id,
        { config: {} },
        foreignUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(componentRepo.update)
      .not.toHaveBeenCalled();

    expect(cacheMock.del)
      .not.toHaveBeenCalled();
  });

  it('UT-BLD-16: should reject deletion by a foreign store owner', async () => {
    componentRepo.findOneBy.mockResolvedValue(
      testComponent,
    );

    await expect(
      service.remove(
        testComponent.id,
        foreignUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(componentRepo.delete)
      .not.toHaveBeenCalled();

    expect(cacheMock.del)
      .not.toHaveBeenCalled();
  });
});

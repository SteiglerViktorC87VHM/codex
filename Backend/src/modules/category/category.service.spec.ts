
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { CategoryService } from './category.service';
import { Category } from './entities/category.entity';

describe('CategoryService', () => {
  let service: CategoryService;

  const categoryRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };

  const owner = {
    userId: 'owner-1',
    role: 'store_owner',
  };

  const foreignUser = {
    userId: 'owner-2',
    role: 'store_owner',
  };

  const createDto = {
    name: 'Férfi ruházat',
    storeId: 'store-1',
  };

  const createTestCategory = () => ({
    id: 'category-1',
    name: 'Férfi ruházat',
    slug: 'ferfi-ruhazat',
    store: {
      id: 'store-1',
      owner: {
        id: 'owner-1',
      },
    },
    products: [],
  });

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          CategoryService,
          {
            provide: getRepositoryToken(Category),
            useValue: categoryRepo,
          },
        ],
      }).compile();

    service = module.get<CategoryService>(
      CategoryService,
    );
  });

  it('should generate a normalized slug when creating a category', async () => {
    const category = createTestCategory();

    categoryRepo.findOne.mockResolvedValue(null);
    categoryRepo.create.mockReturnValue(category);
    categoryRepo.save.mockResolvedValue(category);

    const result = await service.create(createDto);

    expect(categoryRepo.create).toHaveBeenCalledWith({
      ...createDto,
      slug: 'ferfi-ruhazat',
      store: { id: 'store-1' },
    });

    expect(categoryRepo.save)
      .toHaveBeenCalledWith(category);

    expect(result.slug).toBe('ferfi-ruhazat');
  });

  it('should reuse an existing category within the same store', async () => {
    const category = createTestCategory();

    categoryRepo.findOne.mockResolvedValue(category);

    const result = await service.create(createDto);

    expect(categoryRepo.findOne).toHaveBeenCalledWith({
      where: {
        slug: 'ferfi-ruhazat',
        store: { id: 'store-1' },
      },
    });

    expect(result).toEqual(category);
    expect(categoryRepo.create).not.toHaveBeenCalled();
    expect(categoryRepo.save).not.toHaveBeenCalled();
  });

  it('should query categories only for the requested store', async () => {
    const categories = [createTestCategory()];

    categoryRepo.find.mockResolvedValue(categories);

    const result = await service.findAllByStore(
      'store-1',
    );

    expect(categoryRepo.find).toHaveBeenCalledWith({
      where: {
        store: { id: 'store-1' },
      },
      relations: ['store'],
      select: { store: { id: true, name: true, slug: true, description: true } },
    });

    expect(result).toEqual(categories);
  });

  it('should reject a nonexistent category', async () => {
    categoryRepo.findOne.mockResolvedValue(null);

    await expect(
      service.findOne('unknown-category'),
    ).rejects.toThrow(NotFoundException);
  });

  it('should reject deletion by a foreign store owner', async () => {
    categoryRepo.findOne.mockResolvedValue(
      createTestCategory(),
    );

    await expect(
      service.remove('category-1', foreignUser),
    ).rejects.toThrow(ForbiddenException);

    expect(categoryRepo.remove).not.toHaveBeenCalled();
  });

  it('should reject deletion of a category containing products', async () => {
    categoryRepo.findOne.mockResolvedValue({
      ...createTestCategory(),
      products: [{ id: 'product-1' }],
    });

    await expect(
      service.remove('category-1', owner),
    ).rejects.toThrow(ConflictException);

    expect(categoryRepo.remove).not.toHaveBeenCalled();
  });

  it('should allow the owner to delete an empty category', async () => {
    const category = createTestCategory();

    categoryRepo.findOne.mockResolvedValue(category);
    categoryRepo.remove.mockResolvedValue(category);

    const result = await service.remove(
      'category-1',
      owner,
    );

    expect(categoryRepo.remove)
      .toHaveBeenCalledWith(category);

    expect(result).toEqual({
      message: 'Kategória sikeresen törölve',
    });
  });

  it('should reject modification by a foreign store owner', async () => {
    categoryRepo.findOne.mockResolvedValue(
      createTestCategory(),
    );

    await expect(
      service.update(
        'category-1',
        { name: 'Modified category' },
        foreignUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(categoryRepo.save).not.toHaveBeenCalled();
  });

  it('should reject a duplicate slug during category modification', async () => {
    const category = createTestCategory();

    categoryRepo.findOne
      .mockResolvedValueOnce(category)
      .mockResolvedValueOnce(category)
      .mockResolvedValueOnce({
        id: 'category-2',
        slug: 'cipok',
      });

    await expect(
      service.update(
        'category-1',
        { name: 'Cipők' },
        owner,
      ),
    ).rejects.toThrow(ConflictException);

    expect(categoryRepo.save).not.toHaveBeenCalled();
  });
});

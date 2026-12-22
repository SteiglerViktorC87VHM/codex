import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  EntityManager,
  ILike,
  FindOptionsWhere,
  QueryFailedError,
} from 'typeorm';
import { Category } from './entities/category.entity';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

export type CategoryActor = {
  userId?: string;
  storeId?: string;
  role?: string | string[];
  roles?: string | string[];
};

function isCategoryAdmin(actor?: CategoryActor): boolean {
  const role = actor?.role || actor?.roles;
  return Array.isArray(role)
    ? role.some(
        (value) => typeof value === 'string' && value.toUpperCase() === 'ADMIN',
      )
    : typeof role === 'string' && role.toUpperCase() === 'ADMIN';
}

const categoryStoreFields = {
  id: true,
  name: true,
  slug: true,
  description: true,
} as const;

@Injectable()
export class CategoryService {
  constructor(
    @InjectRepository(Category)
    private categoryRepository: Repository<Category>,
  ) {}

  private generateSlug(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-')
      .replace(/[^\w-]+/g, '')
      .replace(/--+/g, '-')
      .replace(/^-+/, '')
      .replace(/-+$/, '');
  }

  async create(createCategoryDto: CreateCategoryDto, tx?: EntityManager) {
    const repo = tx ? tx.getRepository(Category) : this.categoryRepository;
    const { name, storeId } = createCategoryDto;

    let slug = createCategoryDto.slug;
    if (!slug || slug.trim() === '') {
      slug = this.generateSlug(name);
    }

    const where = { slug, store: { id: storeId } };
    const existingCategory = await repo.findOne({ where });

    if (existingCategory) {
      return existingCategory;
    }

    const newCategory = repo.create({
      ...createCategoryDto,
      slug,
      store: { id: storeId },
    });

    try {
      // Keep a concurrent unique-key conflict recoverable inside a product transaction.
      if (tx) return await tx.transaction((inner) => inner.save(newCategory));
      return await repo.save(newCategory);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        'code' in error.driverError &&
        error.driverError.code === '23505'
      ) {
        const concurrentCategory = await repo.findOne({
          where,
        });
        if (concurrentCategory) return concurrentCategory;
      }
      throw error;
    }
  }

  // --- ÚJ: KATEGÓRIÁK LEKÉRÉSE BOLTONKÉNT ---
  async findAllByStore(storeId: string) {
    return await this.categoryRepository.find({
      where: { store: { id: storeId } },
      relations: ['store'],
      select: { store: categoryStoreFields },
    });
  }

  async findAllGlobal(
    currentUser: CategoryActor | undefined,
    filters?: { storeId?: string; search?: string },
  ) {
    const baseWhere: FindOptionsWhere<Category> = {};

    // --- BIZTONSÁGOS ADMIN ELLENŐRZÉS ---
    const isAdmin = isCategoryAdmin(currentUser);

    if (!isAdmin && !currentUser?.userId)
      throw new ForbiddenException('Hiányzó felhasználói kontextus.');

    let enforcedStoreId = filters?.storeId;

    // Ha NEM admin, erőszakkal felülírjuk a saját boltjára!
    if (!isAdmin) {
      enforcedStoreId = currentUser?.storeId || currentUser?.userId;
    }

    // Ha van enforcedStoreId, alkalmazzuk
    if (enforcedStoreId) {
      if (!isAdmin) {
        baseWhere.store = { owner: { id: enforcedStoreId } };
      } else {
        // Ha az admin hívja egy adott bolt ID-jával a szűrőből
        baseWhere.store = { id: enforcedStoreId };
      }
    }

    let finalWhere: FindOptionsWhere<Category> | FindOptionsWhere<Category>[] =
      baseWhere;

    // Szöveges keresés a kategória nevére (ILike kompatibilis Postgreshez)
    if (filters?.search) {
      finalWhere = [
        { ...baseWhere, name: ILike(`%${filters?.search}%`) },
        { ...baseWhere, slug: ILike(`%${filters?.search}%`) },
      ];
    }

    return await this.categoryRepository.find({
      where: finalWhere,
      relations: ['store'],
      select: { store: categoryStoreFields },
    });
  }

  async findOne(id: string) {
    const category = await this.categoryRepository.findOne({
      where: { id },
      relations: ['store'],
      select: { store: categoryStoreFields },
    });

    if (!category) {
      throw new NotFoundException('A keresett kategória nem található!');
    }

    return category;
  }

  // --- ÚJ: BIZTONSÁGOS KATEGÓRIA TÖRLÉS ---
  async remove(id: string, user: CategoryActor | undefined) {
    const category = await this.categoryRepository.findOne({
      where: { id },
      relations: ['store', 'store.owner', 'products'],
    });

    if (!category) {
      throw new NotFoundException('A keresett kategória nem található!');
    }

    // Biztonságos admin ellenőrzés
    const isAdmin = isCategoryAdmin(user);

    const isOwner = user?.userId && category.store?.owner?.id === user.userId;

    // 1. Jogosultság ellenőrzése: Csak akkor tiltjuk, ha SEM nem admin, SEM nem a tulajdonos
    if (!isAdmin && !isOwner) {
      throw new ForbiddenException(
        'Nincs jogosultságod törölni ezt a kategóriát!',
      );
    }

    // 2. Üzleti logika ellenőrzése (Vannak-e benne termékek?)
    if (category.products && category.products.length > 0) {
      throw new ConflictException(
        `Nem törölheted ezt a kategóriát, mert még ${category.products.length} termék van benne! Először helyezd át vagy töröld a termékeket.`,
      );
    }

    await this.categoryRepository.remove(category);
    return { message: 'Kategória sikeresen törölve' };
  }

  async update(
    id: string,
    updateCategoryDto: UpdateCategoryDto,
    user: CategoryActor,
  ) {
    const category = await this.findOne(id);

    // Lekérjük a boltot a tulajdonos ellenőrzéséhez, ha a findOne nem hozta volna be
    const categoryWithStore = await this.categoryRepository.findOne({
      where: { id },
      relations: ['store', 'store.owner'],
    });

    // Biztonságos admin ellenőrzés itt is
    const isAdmin = isCategoryAdmin(user);

    const isOwner =
      user?.userId && categoryWithStore?.store?.owner?.id === user.userId;

    // 1. Jogosultság ellenőrzése
    if (!isAdmin && !isOwner) {
      throw new ForbiddenException(
        'Nincs jogosultságod módosítani ezt a kategóriát!',
      );
    }

    let newSlug = category.slug;

    if (updateCategoryDto.name) {
      category.name = updateCategoryDto.name;
      newSlug =
        updateCategoryDto.slug || this.generateSlug(updateCategoryDto.name);
    } else if (updateCategoryDto.slug) {
      newSlug = updateCategoryDto.slug;
    }

    if (newSlug !== category.slug) {
      const existingCategory = await this.categoryRepository.findOne({
        where: {
          slug: newSlug,
          store: { id: category.store.id },
        },
      });

      if (existingCategory) {
        throw new ConflictException(
          'Már létezik ilyen nevű (vagy URL azonosítójú) kategória ebben a boltban!',
        );
      }

      category.slug = newSlug;
    }

    return await this.categoryRepository.save(category);
  }
}

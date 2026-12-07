import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { CreatePageDto } from './dto/create-page.dto';
import { UpdatePageDto } from './dto/update-page.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Page } from './entities/page.entity';
import { Repository, ILike, FindOptionsWhere, EntityManager } from 'typeorm';
import { StoreService } from '../store/store.service'; // Ezt be kell húznunk a tulajdonos ellenőrzéséhez!
import { Store } from '../store/entities/store.entity';
import {
  assertBuilderRevision,
  finishBuilderRevision,
} from '../component/builder-revision';

@Injectable()
export class PageService {
  constructor(
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    @InjectRepository(Page)
    private repository: Repository<Page>,
    private storeService: StoreService, // Injektáljuk a Store modult
  ) {}

  private isAdmin(user: any): boolean {
    return String(user?.role).toLowerCase() === 'admin';
  }

  private assertStoreOwner(store: any, user: any): void {
    if (
      !this.isAdmin(user) &&
      (!user?.userId || store?.owner?.id !== user.userId)
    ) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a bolthoz!');
    }
  }

  // --- NYILVÁNOS: Csak az adott bolthoz tartozó oldalakat adja vissza ---
  async findAllByStore(storeId: string) {
    return await this.repository.find({
      where: { storeId },
      order: { createdAt: 'ASC' },
    });
  }

  // --- NYILVÁNOS: Egy konkrét oldal lekérése (vásárlóknak) ---
  async findOne(id: string, includeOwnership = false) {
    // Ownership is loaded only for internal authorization, not public responses.
    const page = includeOwnership
      ? await this.repository.findOne({
          where: { id },
          relations: ['store', 'store.owner'],
        })
      : await this.repository.findOneBy({ id });
    if (!page) throw new NotFoundException('Az oldal nem található!');
    return page;
  }

  // --- VÉDETT: Oldal létrehozása ---
  private async editBuilderPage<T extends object>(
    storeId: string,
    user: any,
    revision: string,
    write: (manager: EntityManager) => Promise<T>,
  ) {
    const result = await this.repository.manager.transaction(
      async (manager) => {
        const store = await manager.findOne(Store, {
          where: { id: storeId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!store) throw new NotFoundException('A bolt nem található!');
        this.assertStoreOwner(
          await manager.findOne(Store, {
            where: { id: storeId },
            relations: ['owner'],
          }),
          user,
        );
        await assertBuilderRevision(manager, storeId, revision);
        const written = await write(manager);
        return {
          ...written,
          revision: await finishBuilderRevision(manager, storeId, revision),
        };
      },
    );
    await this.cacheManager.del(`/page/store/${storeId}`);
    return result;
  }

  async create(createPageDto: CreatePageDto, user: any, revision?: string) {
    if (revision !== undefined) {
      return this.editBuilderPage(
        createPageDto.storeId,
        user,
        revision,
        (manager) => manager.save(Page, createPageDto),
      );
    }
    const store = await this.storeService.findOne(createPageDto.storeId);
    if (!store) throw new NotFoundException('A bolt nem található!');

    // Jogosultság ellenőrzése
    this.assertStoreOwner(store, user);

    const savedPage = await this.repository.save(createPageDto);
    await this.cacheManager.del(`/page/store/${savedPage.storeId}`); // Cache törlése

    return savedPage;
  }

  // --- VÉDETT: Globális listázás (Kizárólag Admin) ---
  async findAll(
    currentUser: any,
    filters?: { storeId?: string; search?: string },
  ) {
    const baseWhere: FindOptionsWhere<Page> = {};

    if (!this.isAdmin(currentUser)) {
      if (!currentUser?.userId)
        throw new ForbiddenException('Hiányzó felhasználói kontextus!');
      baseWhere.store = { owner: { id: currentUser.userId } } as any;
    }
    if (filters?.storeId) baseWhere.storeId = filters.storeId;

    let finalWhere: FindOptionsWhere<Page> | FindOptionsWhere<Page>[] =
      baseWhere;

    // Szöveges keresés az oldal címére VAGY a slug-ra
    if (filters?.search) {
      finalWhere = [
        { ...baseWhere, title: ILike(`%${filters?.search}%`) },
        { ...baseWhere, slug: ILike(`%${filters?.search}%`) },
      ];
    }

    return await this.repository.find({
      where: finalWhere,
      // order: { createdAt: 'DESC' } // Opcionális
    });
  }

  // --- VÉDETT: Oldal módosítása ---
  async update(id: string, updatePageDto: UpdatePageDto, user: any) {
    const page = await this.repository.findOne({
      where: { id },
      relations: ['store', 'store.owner'],
    });

    if (!page) throw new NotFoundException('Az oldal nem található!');

    this.assertStoreOwner(page.store, user);

    const targetStoreId = updatePageDto.storeId;
    if (targetStoreId !== undefined && targetStoreId !== page.storeId) {
      if (typeof targetStoreId !== 'string' || !targetStoreId.trim()) {
        throw new BadRequestException('Érvénytelen célbolt!');
      }
      const targetStore = await this.storeService.findOne(targetStoreId);
      if (!targetStore) throw new NotFoundException('A célbolt nem található!');
      this.assertStoreOwner(targetStore, user);
    }

    await this.repository.update(id, updatePageDto);
    await this.cacheManager.del(`/page/store/${page.storeId}`);
    if (targetStoreId !== undefined && targetStoreId !== page.storeId) {
      await this.cacheManager.del(`/page/store/${targetStoreId}`);
    }

    return await this.findOne(id);
  }

  // --- VÉDETT: Oldal törlése ---
  async remove(id: string, user: any, revision?: string) {
    const page = await this.repository.findOne({
      where: { id },
      relations: ['store', 'store.owner'],
    });

    if (!page) throw new NotFoundException('Az oldal nem található!');

    // 2. Jogosultság ellenőrzés KÖZVETLENÜL a relációból
    this.assertStoreOwner(page.store, user);

    if (revision !== undefined) {
      return this.editBuilderPage(
        page.storeId,
        user,
        revision,
        async (manager) => {
          const deleted = await manager.delete(Page, {
            id,
            storeId: page.storeId,
          });
          if (deleted.affected !== 1)
            throw new NotFoundException('Az oldal nem található!');
          return deleted;
        },
      );
    }
    const result = await this.repository.delete(id);
    await this.cacheManager.del(`/page/store/${page.storeId}`);

    return result;
  }
}

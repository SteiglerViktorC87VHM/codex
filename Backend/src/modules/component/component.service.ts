import type { StoreActor } from '../store-team/store-access.service';
import { SaveBuilderDto } from './dto/save-builder.dto';
import { Store } from '../store/entities/store.entity';
import { StoreConfig } from '../store/entities/store-config';
import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { CreateComponentDto } from './dto/create-component.dto';
import { UpdateComponentDto } from './dto/update-component.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Component } from './entities/component.entity';
import { EntityManager, Repository } from 'typeorm';
import { Page } from '../page/entities/page.entity';
import { validateBuilderDesign } from './builder-design';
import { validateBuilderVideo } from './builder-video';
import { PageService } from '../page/page.service'; // Behozzuk a PageService-t!
import {
  assertBuilderRevision,
  finishBuilderRevision,
  readBuilderRevision,
} from './builder-revision';

@Injectable()
export class ComponentService {
  constructor(
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    @InjectRepository(Component)
    private componentRepository: Repository<Component>,
    private pageService: PageService, // Injektáljuk
  ) {}

  private isAdmin(user: StoreActor | undefined): boolean {
    return user?.role?.toLowerCase() === 'admin';
  }

  private async assertCanEditPage(
    pageId: string,
    user: StoreActor | undefined,
    manager?: EntityManager,
  ): Promise<void> {
    const page = manager
      ? await manager.findOne(Page, {
          where: { id: pageId },
          relations: ['store', 'store.owner'],
        })
      : await this.pageService.findOne(pageId, true);
    if (!page) throw new NotFoundException('Az oldal nem található!');
    if (
      !this.isAdmin(user) &&
      (!user?.userId || page.store?.owner?.id !== user.userId)
    ) {
      throw new ForbiddenException(
        'Nincs jogosultságod módosítani ezt az oldalt!',
      );
    }
  }

  // --- NYILVÁNOS: Oldal komponenseinek lekérése (vásárlóknak) ---
  async findAllByPage(pageId: string) {
    return await this.componentRepository.find({
      where: { pageId },
      order: { order: 'ASC' },
    });
  }

  // --- NYILVÁNOS: Egy adott komponens lekérése ---
  async findOne(id: string) {
    const component = await this.componentRepository.findOneBy({ id });
    if (!component) throw new NotFoundException('A komponens nem található!');
    return component;
  }

  private validateComponentTree(
    config: unknown,
    type: string,
    depth = 0,
  ): asserts config is Record<string, unknown> {
    if (
      !config ||
      typeof config !== 'object' ||
      Array.isArray(config) ||
      depth > 32
    ) {
      throw new BadRequestException(
        'Érvénytelen vagy túl mély komponensbeállítás!',
      );
    }
    if (
      'styles' in config &&
      config.styles &&
      typeof config.styles === 'object'
    ) {
      const styles = config.styles;
      if ('design' in styles) validateBuilderDesign(styles.design);
      if ('flowSize' in styles) this.validateFlowSize(styles.flowSize);
      if (
        ('layerName' in styles &&
          (typeof styles.layerName !== 'string' ||
            styles.layerName.length > 80)) ||
        ('hidden' in styles && typeof styles.hidden !== 'boolean') ||
        ('positionLocked' in styles &&
          typeof styles.positionLocked !== 'boolean') ||
        ('sizeLocked' in styles && typeof styles.sizeLocked !== 'boolean')
      ) {
        throw new BadRequestException('Érvénytelen rétegbeállítás!');
      }
    }
    if (
      'styles' in config &&
      config.styles &&
      typeof config.styles === 'object'
    ) {
      const styles = config.styles;
      if (
        ('imageFit' in styles &&
          styles.imageFit !== 'contain' &&
          styles.imageFit !== 'cover' &&
          styles.imageFit !== 'fill') ||
        ('imagePosition' in styles &&
          styles.imagePosition !== 'left' &&
          styles.imagePosition !== 'right' &&
          styles.imagePosition !== 'top' &&
          styles.imagePosition !== 'bottom' &&
          styles.imagePosition !== 'center') ||
        ('lockAspectRatio' in styles &&
          typeof styles.lockAspectRatio !== 'boolean')
      ) {
        throw new BadRequestException('Érvénytelen képillesztési beállítás!');
      }
    }
    if (
      'content' in config &&
      config.content &&
      typeof config.content === 'object'
    ) {
      if (type === 'VIDEO') validateBuilderVideo(config.content);
      if ('reviewOptions' in config.content)
        this.validateReviewOptions(config.content.reviewOptions);
      const entries: unknown = Reflect.get(config.content, 'itemsText');
      if (
        entries !== undefined &&
        (typeof entries !== 'string' ||
          entries.length > 12000 ||
          entries.trimEnd().split(/\r?\n/).length > 20)
      ) {
        throw new BadRequestException('Legfeljebb 20 listaelem adható meg.');
      }
      const deadline: unknown = Reflect.get(config.content, 'deadline');
      if (
        deadline !== undefined &&
        (typeof deadline !== 'string' ||
          (deadline !== '' &&
            (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(deadline) ||
              !Number.isFinite(Date.parse(deadline)))))
      ) {
        throw new BadRequestException('Érvénytelen határidő.');
      }
      const promotionLink: unknown = Reflect.get(
        config.content,
        'promotionLink',
      );
      if (
        promotionLink !== undefined &&
        (typeof promotionLink !== 'string' || promotionLink.length > 2048)
      ) {
        throw new BadRequestException('Érvénytelen ajánlati hivatkozás.');
      }
      if (typeof promotionLink === 'string' && promotionLink) {
        try {
          const url = new URL(promotionLink);
          if (url.protocol !== 'https:' || url.username || url.password)
            throw new Error();
        } catch {
          throw new BadRequestException(
            'Az ajánlat hivatkozása hitelesítő adatok nélküli HTTPS-cím lehet.',
          );
        }
      }
      for (const field of ['intrinsicWidth', 'intrinsicHeight']) {
        if (!Object.hasOwn(config.content, field)) continue;
        const value: unknown = Reflect.get(config.content, field);
        if (
          typeof value !== 'number' ||
          !Number.isSafeInteger(value) ||
          value <= 0 ||
          value > 50000
        ) {
          throw new BadRequestException('Érvénytelen eredeti képméret!');
        }
      }
    }
    if (
      'styles' in config &&
      config.styles &&
      typeof config.styles === 'object' &&
      'responsive' in config.styles
    ) {
      this.validateResponsiveStyles(config.styles.responsive);
    }
    if (!('children' in config) || config.children == null) return;
    if (!Array.isArray(config.children))
      throw new BadRequestException(
        'A beágyazott komponenseket listában kell megadni!',
      );
    const children: unknown[] = config.children;
    for (const child of children) {
      if (
        !child ||
        typeof child !== 'object' ||
        !('id' in child) ||
        typeof child.id !== 'string' ||
        !child.id ||
        !('type' in child) ||
        typeof child.type !== 'string' ||
        !child.type.trim()
      ) {
        throw new BadRequestException('Érvénytelen beágyazott komponens!');
      }
      this.validateComponentTree(child, child.type, depth + 1);
    }
  }

  private validateReviewOptions(value: unknown) {
    const invalid = () =>
      new BadRequestException('Érvénytelen értékelési blokkbeállítás!');
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw invalid();
    for (const [field, setting] of Object.entries(value) as [
      string,
      unknown,
    ][]) {
      switch (field) {
        case 'layout':
          if (
            setting !== 'grid' &&
            setting !== 'vertical' &&
            setting !== 'horizontal'
          )
            throw invalid();
          break;
        case 'sort':
          if (
            setting !== 'newest' &&
            setting !== 'oldest' &&
            setting !== 'highest' &&
            setting !== 'lowest'
          )
            throw invalid();
          break;
        case 'limit':
          if (
            typeof setting !== 'number' ||
            !Number.isInteger(setting) ||
            setting < 1 ||
            setting > 40
          )
            throw invalid();
          break;
        case 'cardWidth':
          if (
            typeof setting !== 'number' ||
            !Number.isInteger(setting) ||
            setting < 120 ||
            setting > 800
          )
            throw invalid();
          break;
        case 'stars':
          if (
            !Array.isArray(setting) ||
            setting.length > 5 ||
            !setting.every(
              (star: unknown) =>
                typeof star === 'number' &&
                Number.isInteger(star) &&
                star >= 1 &&
                star <= 5,
            )
          )
            throw invalid();
          break;
        case 'filters':
        case 'paginate':
          if (typeof setting !== 'boolean') throw invalid();
          break;
        case 'fields':
          if (
            !setting ||
            typeof setting !== 'object' ||
            Array.isArray(setting) ||
            !Object.entries(setting).every(
              ([key, enabled]) =>
                [
                  'average',
                  'distribution',
                  'count',
                  'author',
                  'date',
                  'product',
                  'verified',
                  'reply',
                  'link',
                ].includes(key) && typeof enabled === 'boolean',
            )
          )
            throw invalid();
          break;
        default:
          throw invalid();
      }
    }
  }

  private validateFlowSize(value: unknown) {
    const validSize = (input: unknown) =>
      input === null ||
      (typeof input === 'string' &&
        /^(auto|min-content|max-content|fit-content|\d{1,5}(?:\.\d{1,3})?(?:px|%|vw|vh|em|rem))$/.test(
          input,
        ));
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).length !== 2 ||
      !('width' in value) ||
      !('height' in value) ||
      !validSize(value.width) ||
      !validSize(value.height)
    )
      throw new BadRequestException('Érvénytelen strukturált méret.');
  }

  private validateResponsiveStyles(value: unknown) {
    const invalid = () =>
      new BadRequestException('Érvénytelen eszközspecifikus elrendezés!');
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw invalid();
    for (const [device, override] of Object.entries(value) as [
      string,
      unknown,
    ][]) {
      if (
        (device !== 'tablet' && device !== 'mobile') ||
        !override ||
        typeof override !== 'object' ||
        Array.isArray(override)
      )
        throw invalid();
      for (const [field, setting] of Object.entries(override) as [
        string,
        unknown,
      ][]) {
        switch (field) {
          case 'left':
          case 'top':
          case 'width':
          case 'height':
            if (
              typeof setting !== 'string' ||
              !/^\d{1,5}px$/.test(setting) ||
              Number.parseInt(setting, 10) > 20000
            )
              throw invalid();
            break;
          case 'textAlign':
            if (
              setting !== 'left' &&
              setting !== 'center' &&
              setting !== 'right'
            )
              throw invalid();
            break;
          case 'hidden':
            if (typeof setting !== 'boolean') throw invalid();
            break;
          default:
            throw invalid();
        }
      }
    }
  }

  private componentRows(pageId: string, componentsData: unknown) {
    if (!Array.isArray(componentsData)) {
      throw new BadRequestException('A komponenseket listában kell megadni!');
    }
    const components: unknown[] = componentsData;
    return components.map((component) => {
      if (
        !component ||
        typeof component !== 'object' ||
        !('type' in component) ||
        typeof component.type !== 'string' ||
        !component.type.trim()
      ) {
        throw new BadRequestException('Érvénytelen komponenstípus!');
      }
      const order = 'order' in component ? (component.order ?? 0) : 0;
      const config = ('config' in component ? component.config : undefined) ?? {
        content: ('content' in component ? component.content : undefined) ?? {},
        styles: ('styles' in component ? component.styles : undefined) ?? {},
        children:
          ('children' in component ? component.children : undefined) ?? [],
      };
      if (
        typeof order !== 'number' ||
        !Number.isSafeInteger(order) ||
        order < -2147483648 ||
        order > 2147483647
      ) {
        throw new BadRequestException('Érvénytelen komponensbeállítás!');
      }
      this.validateComponentTree(config, component.type);
      return { type: component.type, order, pageId, config };
    });
  }

  private async replaceComponents(
    manager: EntityManager,
    pageId: string,
    rows: ReturnType<ComponentService['componentRows']>,
  ) {
    const repository = manager.getRepository(Component);
    const components = repository.create(rows);
    await repository.delete({ pageId });
    return repository.save(components);
  }

  async syncByPage(
    pageId: string,
    componentsData: unknown,
    currentUser: StoreActor | undefined,
  ) {
    const rows = this.componentRows(pageId, componentsData);
    const saved = await this.componentRepository.manager.transaction(
      async (manager) => {
        const page = await manager.findOne(Page, {
          where: { id: pageId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!page) throw new NotFoundException('Az oldal nem található!');
        await this.assertCanEditPage(pageId, currentUser, manager);
        return this.replaceComponents(manager, pageId, rows);
      },
    );
    await this.cacheManager.del(`/component/page/${pageId}`);
    return saved;
  }

  async getBuilderRevision(storeId: string, actor: StoreActor | undefined) {
    const manager = this.componentRepository.manager;
    const store = await manager.findOne(Store, {
      where: { id: storeId },
      relations: ['owner'],
    });
    if (!store) throw new NotFoundException('A bolt nem található.');
    if (
      !actor?.userId ||
      (!this.isAdmin(actor) && store.owner?.id !== actor.userId)
    ) {
      throw new ForbiddenException(
        'Nincs jogosultságod a bolt szerkesztéséhez.',
      );
    }
    return {
      actorId: actor.userId,
      revision: await readBuilderRevision(manager, storeId),
    };
  }

  async saveBuilder(
    storeId: string,
    input: SaveBuilderDto,
    actor: StoreActor | undefined,
    expected?: string,
  ) {
    const pending = input.pages
      .map((page) => {
        const { components, ...settings } = page;
        return { ...settings, rows: this.componentRows(page.id, components) };
      })
      .sort((left, right) => left.id.localeCompare(right.id));
    if (new Set(pending.map((page) => page.id)).size !== pending.length) {
      throw new BadRequestException('Egy oldal csak egyszer adható meg.');
    }

    const result = await this.componentRepository.manager.transaction(
      async (manager) => {
        const lockedStore = await manager.findOne(Store, {
          where: { id: storeId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!lockedStore) throw new NotFoundException('A bolt nem található.');
        const store = await manager.findOneOrFail(Store, {
          where: { id: storeId },
          relations: ['owner', 'config'],
        });
        if (
          !this.isAdmin(actor) &&
          (!actor?.userId || store.owner?.id !== actor.userId)
        ) {
          throw new ForbiddenException(
            'Nincs jogosultságod a bolt szerkesztéséhez.',
          );
        }
        if (expected !== undefined)
          await assertBuilderRevision(manager, storeId, expected);

        for (const page of pending) {
          const lockedPage = await manager.findOne(Page, {
            where: { id: page.id, storeId },
            lock: { mode: 'pessimistic_write' },
          });
          if (!lockedPage)
            throw new NotFoundException(
              'Az oldal nem található ehhez a bolthoz.',
            );
        }

        const config = store.config ?? manager.create(StoreConfig, { store });
        Object.assign(config, input.config);
        await manager.save(config);

        const saved: { id: string; components: Component[] }[] = [];
        for (const { id, title, slug, settings, rows } of pending) {
          await manager.update(
            Page,
            { id, storeId },
            { title, slug, settings: settings ?? undefined },
          );
          saved.push({
            id,
            components: await this.replaceComponents(manager, id, rows),
          });
        }
        return expected === undefined
          ? { pages: saved }
          : {
              pages: saved,
              revision: await finishBuilderRevision(manager, storeId, expected),
            };
      },
    );
    await Promise.all([
      this.cacheManager.del(`/page/store/${storeId}`),
      ...result.pages.map((page) =>
        this.cacheManager.del(`/component/page/${page.id}`),
      ),
    ]);
    return result;
  }

  // --- VÉDETT: Új komponens létrehozása ---
  async create(
    createComponentDto: CreateComponentDto,
    user: StoreActor | undefined,
  ) {
    await this.assertCanEditPage(createComponentDto.pageId, user);

    this.validateComponentTree(
      createComponentDto.config,
      createComponentDto.type,
    );
    const savedComponent =
      await this.componentRepository.save(createComponentDto);
    await this.cacheManager.del(`/component/page/${savedComponent.pageId}`);
    return savedComponent;
  }

  // --- VÉDETT: Globális listázás (Szuperadmin) ---
  async findAll() {
    return await this.componentRepository.find();
  }

  // --- VÉDETT: Egy komponens frissítése ---
  async update(
    id: string,
    updateComponentDto: UpdateComponentDto,
    user: StoreActor | undefined,
  ) {
    const component = await this.findOne(id);

    await this.assertCanEditPage(component.pageId, user);

    const targetPageId = updateComponentDto.pageId;
    if (targetPageId !== undefined && targetPageId !== component.pageId) {
      if (typeof targetPageId !== 'string' || !targetPageId.trim()) {
        throw new BadRequestException('Érvénytelen céloldal!');
      }
      await this.assertCanEditPage(targetPageId, user);
    }

    if (updateComponentDto.config !== undefined)
      this.validateComponentTree(
        updateComponentDto.config,
        updateComponentDto.type ?? component.type,
      );
    await this.componentRepository.update(id, updateComponentDto);
    await this.cacheManager.del(`/component/page/${component.pageId}`);
    if (targetPageId !== undefined && targetPageId !== component.pageId) {
      await this.cacheManager.del(`/component/page/${targetPageId}`);
    }
    return await this.findOne(id);
  }

  // --- VÉDETT: Egy komponens törlése ---
  async remove(id: string, user: StoreActor | undefined) {
    const component = await this.findOne(id);

    await this.assertCanEditPage(component.pageId, user);

    const result = await this.componentRepository.delete(id);
    await this.cacheManager.del(`/component/page/${component.pageId}`);
    return result;
  }
}

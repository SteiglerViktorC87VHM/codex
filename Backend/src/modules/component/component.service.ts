import { Injectable, Inject, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { CreateComponentDto } from './dto/create-component.dto';
import { UpdateComponentDto } from './dto/update-component.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Component } from './entities/component.entity';
import { Repository, In } from 'typeorm';
import { PageService } from '../page/page.service'; // Behozzuk a PageService-t!

@Injectable()
export class ComponentService {
  constructor(
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    @InjectRepository(Component)
    private componentRepository: Repository<Component>,
    private pageService: PageService, // Injektáljuk
  ) {}

  private isAdmin(user: any): boolean {
    return String(user?.role).toLowerCase() === 'admin';
  }

  private async assertCanEditPage(pageId: string, user: any): Promise<void> {
    const page = await this.pageService.findOne(pageId, true);
    if (!page) throw new NotFoundException('Az oldal nem található!');
    if (!this.isAdmin(user) && (!user?.userId || page.store?.owner?.id !== user.userId)) {
      throw new ForbiddenException('Nincs jogosultságod módosítani ezt az oldalt!');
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

  // --- VÉDETT: Tömeges szinkronizálás (Mentés gombhoz) ---
  // --- KOMPONENSEK SZINKRONIZÁLÁSA / MENTÉSE EGYSZERRE ---
async syncByPage(pageId: string, componentsData: any[], currentUser: any) {
    await this.assertCanEditPage(pageId, currentUser);

    // 3. Meglévő komponensek törlése az oldalról
    await this.componentRepository.delete({ pageId });

    // 4. Új komponensek létrehozása (kezeli a frontendről jövő config objektumot is)
    const newComponents = this.componentRepository.create(
      componentsData.map((compData) => ({
        type: compData.type,
        order: compData.order ?? 0,
        pageId: pageId,
        config: compData.config || {
          content: compData.content || {},
          styles: compData.styles || {},
          children: compData.children || [],
        },
      }))
    );

    const saved = await this.componentRepository.save(newComponents);
    
    // 5. Töröljük a cache-t, hogy a vásárlók is azonnal az új dizájnt lássák
    await this.cacheManager.del(`/component/page/${pageId}`);
    
    return saved;
  }

   
  // --- VÉDETT: Új komponens létrehozása ---
  async create(createComponentDto: CreateComponentDto, user: any) {
    await this.assertCanEditPage(createComponentDto.pageId, user);

    const savedComponent = await this.componentRepository.save(createComponentDto);
    await this.cacheManager.del(`/component/page/${savedComponent.pageId}`);
    return savedComponent;
  }

  // --- VÉDETT: Globális listázás (Szuperadmin) ---
  async findAll() {
    return await this.componentRepository.find();
  }

  // --- VÉDETT: Egy komponens frissítése ---
  async update(id: string, updateComponentDto: UpdateComponentDto, user: any) {
    const component = await this.findOne(id);
    
    await this.assertCanEditPage(component.pageId, user);

    const targetPageId = updateComponentDto.pageId;
    if (targetPageId !== undefined && targetPageId !== component.pageId) {
      if (typeof targetPageId !== 'string' || !targetPageId.trim()) {
        throw new BadRequestException('Érvénytelen céloldal!');
      }
      await this.assertCanEditPage(targetPageId, user);
    }

    await this.componentRepository.update(id, updateComponentDto);
    await this.cacheManager.del(`/component/page/${component.pageId}`);
    if (targetPageId !== undefined && targetPageId !== component.pageId) {
      await this.cacheManager.del(`/component/page/${targetPageId}`);
    }
    return await this.findOne(id);
  }

  // --- VÉDETT: Egy komponens törlése ---
  async remove(id: string, user: any) {
    const component = await this.findOne(id);
    
    await this.assertCanEditPage(component.pageId, user);

    const result = await this.componentRepository.delete(id);
    await this.cacheManager.del(`/component/page/${component.pageId}`);
    return result;
  }
}
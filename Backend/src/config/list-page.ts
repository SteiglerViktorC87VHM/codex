import { BadRequestException } from '@nestjs/common';

export interface ListPage {
  page: number;
  limit: number;
  offset: number;
}

export function listPage(page: unknown, limit: unknown): ListPage | undefined {
  if (page === undefined && limit === undefined) return undefined;
  const parse = (value: unknown, fallback: number, max: number) => {
    if (value === undefined) return fallback;
    if (
      typeof value !== 'string' ||
      !/^[1-9][0-9]{0,9}$/.test(value) ||
      Number(value) > max
    ) {
      throw new BadRequestException('Érvénytelen lapozási paraméter.');
    }
    return Number(value);
  };
  const number = parse(page, 1, 2_147_483_647);
  const count = parse(limit, 30, 100);
  const offset = (number - 1) * count;
  if (offset > 2_147_483_647)
    throw new BadRequestException('Érvénytelen lapozási paraméter.');
  return { page: number, limit: count, offset };
}

export function paginated<T>([items, total]: [T[], number], query: ListPage) {
  return { items, total, page: query.page, limit: query.limit };
}

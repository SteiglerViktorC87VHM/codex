import { BadRequestException, ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

const initialRevision = '00000000-0000-0000-0000-000000000000';
const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
export const builderRevisionPattern = new RegExp(`^${uuid}:${uuid}$`);

export function parseBuilderRevision(value: string | undefined) {
  if (value !== undefined && !builderRevisionPattern.test(value)) {
    throw new BadRequestException('Érvénytelen Builder-verzió.');
  }
  return value;
}

export async function readBuilderRevision(
  manager: EntityManager,
  storeId: string,
): Promise<string> {
  const [stamp] = await manager.query(
    `SELECT epoch.revision::text || ':' || COALESCE(b.revision::text, $2) AS revision
       FROM public.catalog_cache_revisions epoch
       LEFT JOIN public.catalog_cache_revisions b ON b.scope=$1
      WHERE epoch.scope='epoch'`,
    ['/builder/store/' + storeId, initialRevision],
  );
  return stamp.revision;
}

export async function assertBuilderRevision(
  manager: EntityManager,
  storeId: string,
  expected: string,
) {
  if ((await readBuilderRevision(manager, storeId)) !== expected) {
    throw new ConflictException({
      code: 'BUILDER_REVISION_CONFLICT',
      message: 'A szerveren újabb Builder-verzió van.',
    });
  }
}

export async function finishBuilderRevision(
  manager: EntityManager,
  storeId: string,
  expected: string,
): Promise<string> {
  const scope = '/builder/store/' + storeId;
  await manager.query(
    'INSERT INTO public.catalog_cache_revisions(scope, revision) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [scope, initialRevision],
  );
  // Lock after the business writes. Other writers take the revision lock
  // when their deferred trigger runs, after their page and component locks.
  await manager.query(
    'SELECT revision FROM public.catalog_cache_revisions WHERE scope=$1 FOR UPDATE',
    [scope],
  );
  await assertBuilderRevision(manager, storeId, expected);
  await manager.query(
    'SET CONSTRAINTS public.catalog_flush_revisions IMMEDIATE',
  );
  return readBuilderRevision(manager, storeId);
}

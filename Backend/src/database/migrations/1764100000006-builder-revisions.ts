import { MigrationInterface, QueryRunner } from 'typeorm';

export class BuilderRevisions1764100000006 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO public.catalog_cache_revisions(scope)
      SELECT '/builder/store/' || id FROM public.stores
      ON CONFLICT DO NOTHING;

      CREATE FUNCTION public.builder_component_revisions() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      DECLARE sources text;
      BEGIN
        sources := CASE TG_OP
          WHEN 'INSERT' THEN 'SELECT "pageId" FROM new_catalog'
          WHEN 'DELETE' THEN 'SELECT "pageId" FROM old_catalog'
          ELSE 'SELECT "pageId" FROM old_catalog UNION SELECT "pageId" FROM new_catalog'
        END;
        EXECUTE 'INSERT INTO public.catalog_cache_pending(transaction_id, scope)
          SELECT DISTINCT pg_current_xact_id(), ''/builder/store/'' || p."storeId"
          FROM (' || sources || ') changed JOIN public.pages p ON p.id=changed."pageId"
          ON CONFLICT DO NOTHING';
        RETURN NULL;
      END;
      $$;

      CREATE TRIGGER builder_config_truncate AFTER TRUNCATE ON public.store_configs
      FOR EACH STATEMENT EXECUTE FUNCTION public.catalog_advance_epoch('epoch');
    `);
    for (const table of ['pages', 'components', 'store_configs']) {
      const advance =
        table === 'components'
          ? 'public.builder_component_revisions()'
          : "public.catalog_advance_revisions('/builder/store/', 'storeId')";
      for (const [operation, transitions] of [
        ['INSERT', 'NEW TABLE AS new_catalog'],
        ['UPDATE', 'OLD TABLE AS old_catalog NEW TABLE AS new_catalog'],
        ['DELETE', 'OLD TABLE AS old_catalog'],
      ]) {
        await queryRunner.query(`
          CREATE TRIGGER builder_revision_${operation.toLowerCase()}
          AFTER ${operation} ON public.${table} REFERENCING ${transitions}
          FOR EACH STATEMENT EXECUTE FUNCTION ${advance}
        `);
      }
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['pages', 'components', 'store_configs']) {
      for (const operation of ['insert', 'update', 'delete']) {
        await queryRunner.query(
          `DROP TRIGGER builder_revision_${operation} ON public.${table}`,
        );
      }
    }
    await queryRunner.query(`
      DROP TRIGGER builder_config_truncate ON public.store_configs;
      DROP FUNCTION public.builder_component_revisions();
      DELETE FROM public.catalog_cache_revisions WHERE scope LIKE '/builder/store/%';
    `);
  }
}

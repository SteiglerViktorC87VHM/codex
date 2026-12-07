import { MigrationInterface, QueryRunner } from 'typeorm';

export class CatalogCacheRevisions1764100000004 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE public.catalog_cache_revisions (
        scope text PRIMARY KEY,
        revision uuid NOT NULL DEFAULT gen_random_uuid()
      );
      INSERT INTO public.catalog_cache_revisions (scope)
      SELECT 'epoch'
      UNION SELECT 'product-epoch'
      UNION SELECT '/product/store/' || "storeId" FROM public.products
      UNION SELECT '/page/store/' || "storeId" FROM public.pages
      UNION SELECT '/component/page/' || "pageId" FROM public.components;

      CREATE TABLE public.catalog_cache_pending (
        transaction_id xid8 NOT NULL,
        scope text NOT NULL,
        PRIMARY KEY (transaction_id, scope)
      );

      CREATE FUNCTION public.catalog_flush_revisions() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        WITH affected AS (
          DELETE FROM public.catalog_cache_pending
          WHERE transaction_id = NEW.transaction_id
          RETURNING scope
        )
        INSERT INTO public.catalog_cache_revisions(scope)
        SELECT scope FROM affected ORDER BY scope
        ON CONFLICT(scope) DO UPDATE SET revision=gen_random_uuid();
        RETURN NULL;
      END;
      $$;
      CREATE CONSTRAINT TRIGGER catalog_flush_revisions
      AFTER INSERT ON public.catalog_cache_pending DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION public.catalog_flush_revisions();

      CREATE FUNCTION public.catalog_advance_revisions() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      DECLARE
        identifiers text;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          identifiers := format('SELECT %I AS id FROM new_catalog', TG_ARGV[1]);
        ELSIF TG_OP = 'DELETE' THEN
          identifiers := format('SELECT %I AS id FROM old_catalog', TG_ARGV[1]);
        ELSE
          identifiers := format('SELECT %I AS id FROM old_catalog UNION SELECT %I FROM new_catalog', TG_ARGV[1], TG_ARGV[1]);
        END IF;
        EXECUTE format(
          'INSERT INTO public.catalog_cache_pending(transaction_id, scope)
           SELECT DISTINCT pg_current_xact_id(), $1 || id::text FROM (%s) AS affected WHERE id IS NOT NULL
           ON CONFLICT DO NOTHING', identifiers
        ) USING TG_ARGV[0];
        RETURN NULL;
      END;
      $$;

      CREATE FUNCTION public.catalog_advance_epoch() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        INSERT INTO public.catalog_cache_pending(transaction_id, scope)
        VALUES (pg_current_xact_id(), TG_ARGV[0]) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END;
      $$;
    `);
    for (const [table, scope, column] of [
      ['products', '/product/store/', 'storeId'],
      ['pages', '/page/store/', 'storeId'],
      ['components', '/component/page/', 'pageId'],
    ]) {
      for (const [operation, transitions] of [
        ['INSERT', 'NEW TABLE AS new_catalog'],
        ['UPDATE', 'OLD TABLE AS old_catalog NEW TABLE AS new_catalog'],
        ['DELETE', 'OLD TABLE AS old_catalog'],
      ]) {
        await queryRunner.query(`
          CREATE TRIGGER catalog_revisions_${operation.toLowerCase()}
          AFTER ${operation} ON public.${table} REFERENCING ${transitions}
          FOR EACH STATEMENT EXECUTE FUNCTION public.catalog_advance_revisions('${scope}', '${column}')
        `);
      }
    }
    // Category names are embedded in product responses, including legacy shared categories.
    await queryRunner.query(`
      CREATE TRIGGER catalog_category_revisions
      AFTER UPDATE ON public.category
      FOR EACH STATEMENT EXECUTE FUNCTION public.catalog_advance_epoch('product-epoch')
    `);
    for (const table of ['products', 'pages', 'components', 'category']) {
      await queryRunner.query(`
        CREATE TRIGGER catalog_truncate_revisions
        AFTER TRUNCATE ON public.${table}
        FOR EACH STATEMENT EXECUTE FUNCTION public.catalog_advance_epoch('epoch')
      `);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['products', 'pages', 'components', 'category']) {
      await queryRunner.query(
        `DROP TRIGGER catalog_truncate_revisions ON public.${table}`,
      );
    }
    for (const table of ['products', 'pages', 'components']) {
      for (const operation of ['insert', 'update', 'delete']) {
        await queryRunner.query(
          `DROP TRIGGER catalog_revisions_${operation} ON public.${table}`,
        );
      }
    }
    await queryRunner.query(
      'DROP TRIGGER catalog_category_revisions ON public.category',
    );
    await queryRunner.query('DROP TABLE public.catalog_cache_pending');
    await queryRunner.query('DROP FUNCTION public.catalog_flush_revisions()');
    await queryRunner.query('DROP FUNCTION public.catalog_advance_epoch()');
    await queryRunner.query('DROP FUNCTION public.catalog_advance_revisions()');
    await queryRunner.query('DROP TABLE public.catalog_cache_revisions');
  }
}

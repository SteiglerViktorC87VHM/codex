-- Only for a blank, migrated staging DB with two synthetic store_owner accounts.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE fixture(slug text, mail text) ON COMMIT DROP;
INSERT INTO fixture VALUES ('alfa', :'alfa'),('beta', :'beta');
DO $$
DECLARE r record; sid uuid; cid uuid; pid uuid;
BEGIN
 IF current_setting('application_name') <> 'approved-synthetic-fixture'
 OR EXISTS (SELECT FROM stores)
 OR (SELECT count(DISTINCT u.id) FROM users u JOIN fixture f ON f.mail=u.email WHERE u.role='store_owner' AND f.mail LIKE '%@example.test') <> 2
 THEN RAISE EXCEPTION 'Need blank approved fixture and two synthetic owners'; END IF;
 FOR r IN SELECT f.slug,u.id FROM fixture f JOIN users u ON u.email=f.mail LOOP
 INSERT INTO stores(name,slug,"ownerId") VALUES(r.slug,r.slug,r.id) RETURNING id INTO sid;
 INSERT INTO category(name,slug,"storeId") VALUES(r.slug,r.slug,sid) RETURNING id INTO cid;
 INSERT INTO products(name,price,stock,"storeId","categoryId") SELECT r.slug||n,1500,10,sid,cid FROM generate_series(1,100)n;
 FOR i IN 1..3 LOOP
 INSERT INTO pages(title,slug,"storeId") VALUES(r.slug||i,r.slug||i,sid) RETURNING id INTO pid;
 INSERT INTO components(type,config,"pageId","order") SELECT 'TEXT',jsonb_build_object('content',jsonb_build_object('text',r.slug||i||n)),pid,n FROM generate_series(1,10)n;
 END LOOP;
 END LOOP;
END $$;
SELECT s.slug,s.id,p.id AS page FROM stores s JOIN pages p ON p."storeId"=s.id WHERE p.slug=s.slug||'1';
COMMIT;

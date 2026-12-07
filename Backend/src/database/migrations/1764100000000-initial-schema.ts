import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1764100000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "store_id" character varying, "user_id" text NOT NULL, "message" text NOT NULL, "is_read" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "products" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "price" numeric(10,2) NOT NULL, "compareAtPrice" numeric(10,2), "stock" integer NOT NULL DEFAULT '0', "shortDescription" character varying(300), "description" text, "imageUrl" text, "images" jsonb NOT NULL DEFAULT '[]', "sku" character varying(100), "brand" character varying(100), "weight" numeric(8,3), "specifications" jsonb NOT NULL DEFAULT '{}', "storeId" uuid NOT NULL, "categoryId" uuid NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "averageRating" numeric(3,2) NOT NULL DEFAULT '0', "reviewCount" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_0806c755e0aca124e67c0cf6d7d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "category" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "slug" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "storeId" uuid, CONSTRAINT "UQ_d9aecb7317c6f27c3046ee5962d" UNIQUE ("slug", "storeId"), CONSTRAINT "PK_9c4e4a89e3674fc9f382d733f03" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "store_role" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" character varying, "canManageOrders" boolean NOT NULL DEFAULT false, "canManageProducts" boolean NOT NULL DEFAULT false, "canEditBuilder" boolean NOT NULL DEFAULT false, "canManageTeam" boolean NOT NULL DEFAULT false, "canManageAnalytics" boolean NOT NULL DEFAULT false, "canManagePlugins" boolean NOT NULL DEFAULT false, "canManageStore" boolean NOT NULL DEFAULT false, "canManageCustomers" boolean NOT NULL DEFAULT false, "canManageReviews" boolean NOT NULL DEFAULT false, "canViewAuditLogs" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "storeId" uuid, CONSTRAINT "PK_cb38e0d2dedb7a910c6f268c2f7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "store_member" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "joinedAt" TIMESTAMP NOT NULL DEFAULT now(), "userId" uuid, "storeId" uuid, "roleId" uuid, CONSTRAINT "PK_96dbf5e1c5b6cfcc4001d767a58" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_role_enum" AS ENUM('user', 'admin', 'store_owner')`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "username" character varying, "password" character varying NOT NULL, "role" "public"."users_role_enum" NOT NULL DEFAULT 'user', "phone" character varying, "address" character varying, "city" character varying, "zip" character varying, "profilePicture" character varying, "preferences" jsonb NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "UQ_fe0bb3f6520ee0469504521e710" UNIQUE ("username"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "components" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" character varying NOT NULL, "config" jsonb NOT NULL, "order" integer NOT NULL DEFAULT '0', "pageId" uuid NOT NULL, CONSTRAINT "PK_0d742661c63926321b5f5eac1ad" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "pages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying NOT NULL, "slug" character varying NOT NULL, "settings" jsonb, "isHome" boolean NOT NULL DEFAULT false, "storeId" uuid NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_8f21ed625aa34c8391d636b7d3b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "plugins" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "version" character varying NOT NULL, "description" text, "sdk_version" character varying NOT NULL, "identifier" character varying NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "is_archived" boolean NOT NULL DEFAULT false, "ui_manifest" jsonb, "category" character varying NOT NULL DEFAULT 'other', "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_0479844f05c1132f8929cab1c8a" UNIQUE ("name"), CONSTRAINT "UQ_7b3b7167b2c13f731fde039c085" UNIQUE ("identifier"), CONSTRAINT "PK_bb3d17826b76295957a253ba73e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "installed_plugins" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "store_id" uuid NOT NULL, "plugin_id" uuid NOT NULL, "config" jsonb, "enabled" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_8193a84b39afb2d6bc37eed457a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_installed_plugins_store_plugin" ON "installed_plugins" ("store_id", "plugin_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "store_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "primaryColor" character varying NOT NULL DEFAULT '#3b82f6', "secondaryColor" character varying NOT NULL DEFAULT '#001529', "backgroundColor" character varying NOT NULL DEFAULT '#0a0f1a', "logoUrl" character varying, "bannerText" character varying NOT NULL DEFAULT 'Üdvözöljük boltunkban!', "blocks" json, "storeId" uuid, CONSTRAINT "REL_0491e49f35fe4837d09117518c" UNIQUE ("storeId"), CONSTRAINT "PK_d5df95cbc1e9acb86915c8e28e0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "stores" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" character varying, "slug" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "stripe_account_id" character varying, "last_marketing_sent_at" TIMESTAMP, "ownerId" uuid NOT NULL, CONSTRAINT "UQ_a205ca5a37fa5e10005f003aaf3" UNIQUE ("name"), CONSTRAINT "UQ_790b2968701a6ff5ff383237765" UNIQUE ("slug"), CONSTRAINT "PK_7aa6e7d71fa7acdd7ca43d7c9cb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "order_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "product_id" uuid, "product_name" character varying NOT NULL, "quantity" integer NOT NULL, "unit_price" numeric(10,2) NOT NULL, "invoice_eligible_units" integer, CONSTRAINT "PK_005269d8574e6fac0493715c308" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."orders_status_enum" AS ENUM('PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "orders" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "store_id" uuid NOT NULL, "user_id" uuid, "customerName" character varying, "customerEmail" character varying, "city" character varying, "address" character varying, "paymentMethod" character varying NOT NULL DEFAULT 'cash', "payment_attempt_expires_at" TIMESTAMP WITH TIME ZONE, "stripe_payment_intent_id" character varying(255), "phone" character varying, "tracking_code" character varying, "tracker_id" character varying, "status" "public"."orders_status_enum" NOT NULL DEFAULT 'PENDING', "total" numeric(10,2) NOT NULL, "invoice_attempt_state" character varying(32), "invoice_payment_method" character varying(24), "invoice_attempt_started_at" TIMESTAMP WITH TIME ZONE, "invoice_attempt_binding" character varying(64), "invoice_provider_document_id" character varying(64), "shipping_zip" character varying(4), "invoice_billing_details" jsonb, "invoiceNumber" character varying, "invoiceDownloadUrl" character varying, "couponCode" character varying(64), "coupon_id" uuid, "coupon_release_state" character varying(16), "discountAmount" numeric(10,2) NOT NULL DEFAULT '0', "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_710e2d4957aa5878dfe94e4ac2f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_orders_stripe_payment_intent_id" ON "orders" ("stripe_payment_intent_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "webhook_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "plugin_id" uuid, "order_id" uuid, "event_type" character varying NOT NULL, "payload" jsonb NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_4cba37e6a0acb5e1fc49c34ebfd" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "system_settings" ("id" integer NOT NULL DEFAULT '1', "maintenance_mode" boolean NOT NULL DEFAULT false, "maintenance_message" character varying NOT NULL DEFAULT 'A rendszer jelenleg karbantartás alatt áll. Kérjük, próbálja újra később!', "allow_new_stores" boolean NOT NULL DEFAULT true, "cart_reservation_minutes" integer NOT NULL DEFAULT '15', "marketing_cooldown_days" integer NOT NULL DEFAULT '7', CONSTRAINT "PK_82521f08790d248b2a80cc85d40" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "product_reservations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "quantity" integer NOT NULL, "session_id" character varying NOT NULL, "expires_at" TIMESTAMP NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "product_id" uuid, CONSTRAINT "PK_0c7788a596679119fcb83b77324" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "productId" uuid NOT NULL, "storeId" uuid NOT NULL, "userId" uuid NOT NULL, "rating" integer NOT NULL, "title" character varying(150), "comment" text, "isVerifiedPurchase" boolean NOT NULL DEFAULT false, "storeReply" text, "storeReplyByUserId" uuid, "storeReplyAt" TIMESTAMP, "isFlagged" boolean NOT NULL DEFAULT false, "flagReason" character varying(500), "flaggedByUserId" uuid, "flaggedAt" TIMESTAMP, "deletedByUserId" uuid, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP, CONSTRAINT "PK_231ae565c273ee700b283f15c1d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_1f4dda5f4cd84f3803256188b8" ON "reviews" ("productId", "userId") WHERE "deletedAt" IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "stripe_connect_attempts" ("store_id" uuid NOT NULL, "attempt_id" uuid NOT NULL, "installation_id" uuid NOT NULL, "actor_id" uuid NOT NULL, "state_hash" character varying(64) NOT NULL, "account_id" character varying(255), "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "completed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_03d2457495d3f34dad0a2c2a389" UNIQUE ("state_hash"), CONSTRAINT "UQ_cda68d4a4d35d15774f710a97e2" UNIQUE ("account_id"), CONSTRAINT "PK_eb9ce54fa78661036fce4c5e52a" PRIMARY KEY ("store_id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "checkout_attempts" ("key_hash" character varying(64) NOT NULL, "request_hash" character varying(64) NOT NULL, "order_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_bb3627b1c4ab5db913e30abf84a" PRIMARY KEY ("key_hash"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "coupons" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "storeId" uuid NOT NULL, "code" character varying(64) NOT NULL, "discountType" character varying(20) NOT NULL DEFAULT 'PERCENTAGE', "discountValue" numeric(10,2) NOT NULL, "scope" character varying(32) NOT NULL DEFAULT 'ALL_PRODUCTS', "categoryId" uuid, "productIds" jsonb, "everyNthItem" integer, "minOrderAmount" numeric(10,2), "maxDiscountAmount" numeric(10,2), "maxUses" integer, "usedCount" integer NOT NULL DEFAULT '0', "expiresAt" TIMESTAMP, "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_d7ea8864a0150183770f3e9a8cb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_1cb8eaf46f6b19e9ad3ebea6e5" ON "coupons" ("storeId", "code") `,
    );
    await queryRunner.query(
      `CREATE TABLE "login_audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid, "attemptedEmail" character varying(255), "username" character varying(255), "role" character varying(64), "success" boolean NOT NULL DEFAULT false, "failureReason" character varying(128), "ipAddress" character varying(64), "country" character varying(128), "region" character varying(128), "city" character varying(128), "deviceSummary" character varying(255), "userAgent" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_c4c11c283d96d25b3879e6ccb29" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cd77f34808953694557e863e8f" ON "login_audit_logs" ("attemptedEmail", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3aef8cb179c0ee8ce7cf9e2867" ON "login_audit_logs" ("userId", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "actorUserId" uuid, "actorRole" character varying(32), "storeId" uuid, "action" character varying(80) NOT NULL, "entityType" character varying(50) NOT NULL, "entityId" character varying(120), "metadata" jsonb NOT NULL DEFAULT '{}', "ipAddress" character varying(64), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0ec936941eb8556fcd7a1f0eae" ON "audit_logs" ("action", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0d1c094cc46ef44b3018389dd7" ON "audit_logs" ("storeId", "createdAt") `,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_782da5e50e94b763eb63225d69d" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_ff56834e735fa78a15d0cf21926" FOREIGN KEY ("categoryId") REFERENCES "category"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "category" ADD CONSTRAINT "FK_52d64a21bc11cd2b4bbabcc5d4b" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "store_role" ADD CONSTRAINT "FK_c2ed8e15e51057573f2ef699056" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "store_member" ADD CONSTRAINT "FK_87d4d0b503db5b43ab6614380db" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "store_member" ADD CONSTRAINT "FK_3ee0c30fdc448eadc69bb6a2ede" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "store_member" ADD CONSTRAINT "FK_1f6a61307d93fdb3b433f8b7cf1" FOREIGN KEY ("roleId") REFERENCES "store_role"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "components" ADD CONSTRAINT "FK_6d502c0bc2dca4722e52d54fcc0" FOREIGN KEY ("pageId") REFERENCES "pages"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pages" ADD CONSTRAINT "FK_7c998d8a366263efe3b50feca13" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "installed_plugins" ADD CONSTRAINT "FK_48c21c78e55ad26eef28e686b44" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "installed_plugins" ADD CONSTRAINT "FK_762a025ba0e7d6e0c1cf16d5eec" FOREIGN KEY ("plugin_id") REFERENCES "plugins"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "store_configs" ADD CONSTRAINT "FK_0491e49f35fe4837d09117518c4" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "FK_a447ba082271c05997a61df26df" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_145532db85752b29c57d2b7b1f1" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_9263386c35b6b242540f9493b00" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_b7a7bb813431fc7cd73cced0001" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "webhook_events" ADD CONSTRAINT "FK_a71da59377b35b11c9b33f6f7fe" FOREIGN KEY ("plugin_id") REFERENCES "plugins"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "webhook_events" ADD CONSTRAINT "FK_cf894dc3dad80293bb56bef2ec6" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_reservations" ADD CONSTRAINT "FK_0303803272459f9abfe77e8720e" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_a6b3c434392f5d10ec171043666" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_375e254056be23e89da0ef9ce13" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_7ed5659e7139fc8bc039198cc1f" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "coupons" ADD CONSTRAINT "FK_1759bf86967840352d952797ed8" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  async down(): Promise<void> {
    throw new Error(
      'The initial schema cannot be removed by a migration rollback.',
    );
  }
}

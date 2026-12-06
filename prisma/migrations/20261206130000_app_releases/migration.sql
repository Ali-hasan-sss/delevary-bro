CREATE TABLE "app_version_policy" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "min_version" VARCHAR(32) NOT NULL DEFAULT '0.0.0',
    "android_url" TEXT NOT NULL DEFAULT '',
    "ios_url" TEXT NOT NULL DEFAULT '',
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_version_policy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_releases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "platform" VARCHAR(16) NOT NULL,
    "version" VARCHAR(32) NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "filename" VARCHAR(255) NOT NULL,
    "file_size" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_releases_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "app_releases_platform_created_at_idx" ON "app_releases"("platform", "created_at");

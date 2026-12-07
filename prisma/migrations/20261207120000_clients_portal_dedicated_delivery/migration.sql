-- Client accounts and the client portal, delivery dates, and dedicated bookings.
--
-- Adds only (new tables, new columns that are optional or have a default, two new timeline
-- entry types), plus one relaxation: a request's weight may now be empty, which only a
-- dedicated booking uses. Safe for the code running before this release, as long as that
-- release follows straight away: older code cannot read a request without a weight or a
-- timeline entry of a new type, and both only appear once the new code is in use (see README,
-- Deployment).

-- CreateEnum
CREATE TYPE "client_source" AS ENUM ('DESK', 'SELF');

-- CreateEnum
CREATE TYPE "client_token_purpose" AS ENUM ('INVITE', 'RESET');

-- AlterEnum
ALTER TYPE "quote_activity_type" ADD VALUE 'DELIVERY_CHANGE';
ALTER TYPE "quote_activity_type" ADD VALUE 'CLIENT_CHANGE';

-- AlterTable
ALTER TABLE "quote_requests" ADD COLUMN     "client_id" TEXT,
ADD COLUMN     "dedicated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "delivery_date" DATE,
ADD COLUMN     "load_description" TEXT,
ADD COLUMN     "via_portal" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "quantity_kg" DROP NOT NULL;

-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "contact_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "gstin" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "notes" TEXT,
    "password_hash" TEXT,
    "source" "client_source" NOT NULL DEFAULT 'DESK',
    "created_by_id" TEXT,
    "signup_ip_hash" TEXT,
    "disabled_at" TIMESTAMPTZ(3),
    "invited_at" TIMESTAMPTZ(3),
    "activated_at" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_emails" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_emails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_sessions" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_tokens" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" "client_token_purpose" NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "clients_company_name_idx" ON "clients"("company_name");

-- CreateIndex
CREATE INDEX "clients_signup_ip_hash_created_at_idx" ON "clients"("signup_ip_hash", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "client_emails_email_key" ON "client_emails"("email");

-- CreateIndex
CREATE INDEX "client_emails_client_id_idx" ON "client_emails"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "client_sessions_token_hash_key" ON "client_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "client_sessions_client_id_idx" ON "client_sessions"("client_id");

-- CreateIndex
CREATE INDEX "client_sessions_expires_at_idx" ON "client_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "client_tokens_token_hash_key" ON "client_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "client_tokens_client_id_expires_at_idx" ON "client_tokens"("client_id", "expires_at");

-- CreateIndex
CREATE INDEX "quote_requests_client_id_created_at_idx" ON "quote_requests"("client_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "quote_requests" ADD CONSTRAINT "quote_requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_emails" ADD CONSTRAINT "client_emails_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_sessions" ADD CONSTRAINT "client_sessions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_tokens" ADD CONSTRAINT "client_tokens_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

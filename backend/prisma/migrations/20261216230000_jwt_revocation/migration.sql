-- Persist JWT revocations so logout takes effect server-side until token expiry.
CREATE TABLE "auth_revokedtoken" (
  "jti" VARCHAR(36) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_revokedtoken_pkey" PRIMARY KEY ("jti")
);
CREATE INDEX "auth_revokedtoken_expires_at_idx" ON "auth_revokedtoken"("expires_at");

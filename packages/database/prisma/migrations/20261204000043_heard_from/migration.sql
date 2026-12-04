-- "How did you hear about us?" (docs/specifications/heard_about_us_engineering.md).
-- Additive only. CheckSource is a pre-tenant, counts-grade tally (no token,
-- no answers, no time of day), like EligibilityDraft it has no RLS. The new
-- Case columns sit under the existing tenant_isolation_policy_case.
CREATE TABLE "CheckSource" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "outcome" TEXT NOT NULL,
    "heardFrom" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    CONSTRAINT "CheckSource_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CheckSource_day_idx" ON "CheckSource"("day");

ALTER TABLE "EligibilityDraft" ADD COLUMN "sourceId" TEXT;

ALTER TABLE "Case" ADD COLUMN "heardFrom" TEXT;
ALTER TABLE "Case" ADD COLUMN "utmSource" TEXT;
ALTER TABLE "Case" ADD COLUMN "utmMedium" TEXT;
ALTER TABLE "Case" ADD COLUMN "utmCampaign" TEXT;
ALTER TABLE "Case" ADD COLUMN "utmContent" TEXT;

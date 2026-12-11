-- Distinguish website-archived products (the sync may reactivate them when
-- the website brings them back) from owner-archived ones (stop tracking —
-- the sync must respect the owner's choice).
ALTER TABLE "products" ADD COLUMN "archivedByWebsite" BOOLEAN NOT NULL DEFAULT false;

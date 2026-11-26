-- User_email_key already indexes email and enforces uniqueness. This identical
-- non-unique index adds write/storage cost without improving lookups.
DROP INDEX IF EXISTS "public"."User_email_idx";

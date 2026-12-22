-- One email 7 days before an API key ends (decision 0075). end_email_at is when that email was made; null = not made, so
-- every key from before this migration may still get its email. The table is the @better-auth/api-key plugin's; this
-- column is ours, and the plugin never reads or writes it.
--
-- Safe with the old code still live (server/db/AGENTS.md): one nullable column no old code reads.
ALTER TABLE `apikey` ADD `end_email_at` integer;

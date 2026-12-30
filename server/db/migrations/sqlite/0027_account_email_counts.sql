-- Account emails queued to one address on one Cambodia day (decision 0090), by the address's hash.
--
-- Safe with the old code still live (server/db/AGENTS.md): a new table no old code reads.
CREATE TABLE `account_email_counts` (
	`address_hash` text NOT NULL,
	`day` text NOT NULL,
	`queued` integer NOT NULL,
	PRIMARY KEY(`address_hash`, `day`),
	CONSTRAINT "account_email_counts_queued" CHECK("account_email_counts"."queued" >= 1)
);

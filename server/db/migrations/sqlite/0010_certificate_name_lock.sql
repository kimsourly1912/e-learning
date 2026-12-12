-- A learner's certificate name is locked once their first certificate is issued (owner's decision, Dec 12, 2026;
-- spec "Certificates": issued certificates keep their name, the author fixes typos). The profiles service refuses
-- first with 409 CERTIFICATE_NAME_LOCKED; this trigger is the final guard, so a name saved while the certificate is
-- being issued can't slip past a check made a moment earlier. A CHECK can't compare the old and new row, or look at
-- another table, so it is a trigger (as in decision 0020).
-- The one way through is the author's typo fix (certificate.fixName): it corrects the certificate row first, then
-- sets the profile name to that corrected name. So a profile may take the name of one of the learner's corrected
-- certificates, a name the author has just approved, and nothing else.
-- To remove the lock: a new migration with `DROP TRIGGER profiles_certificate_name_locked;` plus the steps in decision 0029.
CREATE TRIGGER `profiles_certificate_name_locked` BEFORE UPDATE OF `certificate_name` ON `profiles`
WHEN NEW.`certificate_name` IS NOT OLD.`certificate_name`
  AND EXISTS (SELECT 1 FROM `certificates` WHERE `user_id` = OLD.`user_id`)
  AND NOT EXISTS (
    SELECT 1 FROM `certificates`
    WHERE `user_id` = OLD.`user_id` AND `name_corrected_at` IS NOT NULL AND `full_name` = NEW.`certificate_name`
  )
BEGIN
  SELECT RAISE(ABORT, 'CERTIFICATE_NAME_LOCKED');
END;

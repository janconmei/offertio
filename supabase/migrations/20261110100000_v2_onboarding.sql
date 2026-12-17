-- Setup wizard (docs/decisions.md, 43): set when an organisation finishes or skips the
-- wizard; null means it is still shown automatically once.
alter table v2.organisations add column if not exists onboarding_completed_at timestamptz;

-- Everything that exists now came from the old app and must never see the wizard. Only
-- organisations created after this migration start with null.
update v2.organisations set onboarding_completed_at = now() where onboarding_completed_at is null;

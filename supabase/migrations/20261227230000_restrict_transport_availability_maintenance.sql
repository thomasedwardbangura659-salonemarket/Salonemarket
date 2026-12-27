-- Restrict stale-availability maintenance to trusted database/server callers.
-- The public driver-search function invokes this internally as its owner.
-- No customer, driver, trip, or location records are deleted.
REVOKE ALL ON FUNCTION public.transport_expire_stale_availability() FROM PUBLIC, anon, authenticated;

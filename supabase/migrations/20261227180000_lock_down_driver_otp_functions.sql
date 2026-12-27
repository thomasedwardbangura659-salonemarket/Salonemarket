-- Security hardening: prevent public callers from minting driver OTP challenges
-- or choosing driver session token hashes. No application data is modified.
REVOKE ALL ON FUNCTION public.transport_otp_request(text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.transport_otp_verify(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transport_otp_request(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transport_otp_verify(text, text, text) TO service_role;

-- Pin trigger function resolution to an empty search_path.
ALTER FUNCTION public.set_updated_at() SET search_path = '';

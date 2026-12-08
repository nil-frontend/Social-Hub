-- Switch current_user_access_allowed() to SECURITY INVOKER so RLS executes
-- under the caller's own profiles SELECT & row-level privileges.
CREATE OR REPLACE FUNCTION public.current_user_access_allowed()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT auth.uid() IS NOT NULL
       AND EXISTS (
           SELECT 1
           FROM public.profiles p
           WHERE p.id = auth.uid()
             AND p.email_confirmed_at IS NOT NULL
             AND p.approval_status = 'approved'::text
             AND (p.access_starts_at IS NULL OR NOW() >= p.access_starts_at)
             AND (p.access_expires_at IS NULL OR NOW() <= p.access_expires_at)
       );
$$;

REVOKE ALL ON FUNCTION public.current_user_access_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_access_allowed() TO authenticated, service_role;

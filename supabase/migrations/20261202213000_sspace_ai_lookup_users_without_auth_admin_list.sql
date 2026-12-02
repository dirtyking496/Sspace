CREATE OR REPLACE FUNCTION public.sspace_ai_lookup_auth_users(p_emails text[])
RETURNS TABLE(id uuid, email text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT u.id, u.email
  FROM auth.users AS u
  WHERE u.email = ANY (p_emails);
$function$;

REVOKE ALL ON FUNCTION public.sspace_ai_lookup_auth_users(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sspace_ai_lookup_auth_users(text[]) TO service_role;

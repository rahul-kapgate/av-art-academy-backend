-- Registration and Google sign-in require the 'user' role.
-- Admin authorization checks the 'admin' slug.
INSERT INTO public.roles (name, slug)
VALUES ('User', 'user'), ('Admin', 'admin')
ON CONFLICT (slug) DO NOTHING;
--> statement-breakpoint
-- Express is the only intended application entry point. No browser/Data API
-- role should be able to query or mutate these tables directly.
REVOKE ALL PRIVILEGES ON TABLE public.roles, public.users, public.pending_users,
  public.otp_verifications, public.password_reset_sessions, public.user_sessions,
  public.courses, public.course_details FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.roles, public.users, public.pending_users,
         public.otp_verifications, public.password_reset_sessions, public.user_sessions,
         public.courses, public.course_details FROM %I',
        api_role
      );
    END IF;
  END LOOP;
END $$;

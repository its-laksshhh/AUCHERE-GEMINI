-- =============================================================================
-- AucHere — Safe Additive Migration: Open Host Rejoin (Family / No-Login Flow)
-- Allows a host who exited, refreshed, cleared storage, or switched devices to
-- reclaim host control of an existing room using its 6-character room code.
-- No login/password screen is required (uses the silent background session).
-- Idempotent: safe to re-run in Supabase SQL Editor.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.claim_room_host(p_room_code TEXT)
RETURNS public.rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_code TEXT := UPPER(REGEXP_REPLACE(COALESCE(p_room_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  v_room public.rooms%ROWTYPE;
  v_prev_admin UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Session not ready. Please refresh the page and try again.';
  END IF;

  IF LENGTH(v_code) < 6 THEN
    RAISE EXCEPTION 'Enter the full 6-character room code.';
  END IF;

  SELECT * INTO v_room
  FROM public.rooms
  WHERE UPPER(code) = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room "%" not found.', v_code;
  END IF;

  v_prev_admin := v_room.admin_id;

  IF v_room.admin_id IS DISTINCT FROM v_uid THEN
    UPDATE public.rooms
    SET admin_id = v_uid
    WHERE id = v_room.id
    RETURNING * INTO v_room;

    -- Record handover in audit log when the table is installed
    IF to_regclass('public.auction_audit_logs') IS NOT NULL THEN
      INSERT INTO public.auction_audit_logs (room_id, actor_id, action, previous_data, new_data)
      VALUES (
        v_room.id,
        v_uid,
        'claim_host',
        jsonb_build_object('admin_id', v_prev_admin),
        jsonb_build_object('admin_id', v_uid)
      );
    END IF;
  END IF;

  RETURN v_room;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_room_host(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_room_host(TEXT) TO authenticated;

-- Exact 6-character code lookup that works even before/without an active session
CREATE OR REPLACE FUNCTION public.lookup_room_by_code(p_room_code TEXT)
RETURNS SETOF public.rooms
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT *
  FROM public.rooms
  WHERE LENGTH(REGEXP_REPLACE(COALESCE(p_room_code, ''), '[^a-zA-Z0-9]', '', 'g')) = 6
    AND UPPER(code) = UPPER(REGEXP_REPLACE(COALESCE(p_room_code, ''), '[^a-zA-Z0-9]', '', 'g'))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.lookup_room_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_room_by_code(TEXT) TO anon, authenticated;

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';

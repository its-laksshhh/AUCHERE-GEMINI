-- =============================================================================
-- AucHere — Safe Additive Migration: Host-Controlled Auction Management
-- Preserves ALL existing tables, IDs, rooms, teams, players, bids, and history.
-- Idempotent: safe to re-run in Supabase SQL Editor.
-- =============================================================================

-- 1. Create slots table (unlimited player capacity per slot)
CREATE TABLE IF NOT EXISTS public.slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (room_id, name)
);

CREATE INDEX IF NOT EXISTS idx_slots_room_sort ON public.slots (room_id, sort_order, name);

ALTER TABLE public.slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view slots" ON public.slots;
CREATE POLICY "Authenticated users can view slots"
  ON public.slots FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Room admin can insert slots" ON public.slots;
CREATE POLICY "Room admin can insert slots"
  ON public.slots FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = slots.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Room admin can update slots" ON public.slots;
CREATE POLICY "Room admin can update slots"
  ON public.slots FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = slots.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = slots.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Room admin can delete slots" ON public.slots;
CREATE POLICY "Room admin can delete slots"
  ON public.slots FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = slots.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

DROP TRIGGER IF EXISTS update_slots_updated_at ON public.slots;
CREATE TRIGGER update_slots_updated_at
  BEFORE UPDATE ON public.slots
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Extend public.players safely (no drops, no data loss)
ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'boys',
  ADD COLUMN IF NOT EXISTS slot_id UUID REFERENCES public.slots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS marked_unsold_at TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS allocated_to_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS allocated_at TIMESTAMPTZ DEFAULT NULL;

-- Ensure optional fields do NOT auto-assign defaults when omitted / blank in CSV
ALTER TABLE public.players
  ALTER COLUMN category DROP DEFAULT,
  ALTER COLUMN batting_hand DROP DEFAULT,
  ALTER COLUMN is_wicketkeeper DROP DEFAULT;

-- Allow slot = 0 to denote General Slot while keeping positive slot numbers intact
ALTER TABLE public.players DROP CONSTRAINT IF EXISTS players_slot_check;
ALTER TABLE public.players ADD CONSTRAINT players_slot_check CHECK (slot >= 0);

-- Allow gender values ('boys', 'girls')
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'players_gender_check'
  ) THEN
    ALTER TABLE public.players
      ADD CONSTRAINT players_gender_check CHECK (gender IN ('boys', 'girls'));
  END IF;
END $$;

-- Extend players.status to include 'allocated' (distinct from 'sold')
ALTER TABLE public.players DROP CONSTRAINT IF EXISTS players_status_check;
ALTER TABLE public.players
  ADD CONSTRAINT players_status_check
  CHECK (status IN ('unsold', 'bidding', 'sold', 'skipped', 'allocated'));

-- Indexes for large player pools (thousands of players per room)
CREATE INDEX IF NOT EXISTS idx_players_room_gender ON public.players (room_id, gender);
CREATE INDEX IF NOT EXISTS idx_players_room_slot_id ON public.players (room_id, slot_id);
CREATE INDEX IF NOT EXISTS idx_players_room_status ON public.players (room_id, status);
CREATE INDEX IF NOT EXISTS idx_players_allocated_team ON public.players (allocated_to_team_id);

-- Backfill public.slots from any existing positive players.slot numbers
INSERT INTO public.slots (room_id, name, sort_order)
SELECT DISTINCT p.room_id, 'Slot ' || p.slot::TEXT, p.slot
FROM public.players p
WHERE p.slot >= 1
ON CONFLICT (room_id, name) DO NOTHING;

-- Link existing players with slot >= 1 to their newly backfilled slot_id
UPDATE public.players p
SET slot_id = s.id
FROM public.slots s
WHERE p.slot_id IS NULL
  AND p.slot >= 1
  AND s.room_id = p.room_id
  AND s.sort_order = p.slot;

-- 3. Disable timer on existing rooms (keep legacy columns safely without dropping data)
UPDATE public.rooms
SET timer_enabled = false, timer_end_at = NULL
WHERE timer_enabled = true OR timer_end_at IS NOT NULL;

ALTER TABLE public.rooms
  ALTER COLUMN timer_enabled SET DEFAULT false;

-- 4. Audit log table for host operations (sales, edits, unsold, random allocations)
CREATE TABLE IF NOT EXISTS public.auction_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  previous_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_room_created
  ON public.auction_audit_logs (room_id, created_at DESC);

ALTER TABLE public.auction_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Room admin can view audit logs" ON public.auction_audit_logs;
CREATE POLICY "Room admin can view audit logs"
  ON public.auction_audit_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = auction_audit_logs.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );
-- No direct INSERT/UPDATE/DELETE policies: written strictly inside SECURITY DEFINER RPCs.

-- 5. Restrict direct bid inserts to room admin only (participants are read-only)
DROP POLICY IF EXISTS "Team owners can place bids" ON public.bids;
DROP POLICY IF EXISTS "Team owners can place bids outside host mode" ON public.bids;
DROP POLICY IF EXISTS "Room admin can insert bids" ON public.bids;
CREATE POLICY "Room admin can insert bids"
  ON public.bids FOR INSERT TO authenticated
  WITH CHECK (
    amount > 0
    AND EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = bids.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

-- 6. Internal helper: recalculate remaining_budget strictly from sold players
CREATE OR REPLACE FUNCTION public.recalculate_room_team_budgets(p_room_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.teams t
  SET remaining_budget = GREATEST(
    0,
    t.budget - COALESCE((
      SELECT SUM(p.sold_price)::INTEGER
      FROM public.players p
      WHERE p.room_id = p_room_id
        AND p.status = 'sold'
        AND p.sold_to_team_id = t.id
    ), 0)
  )
  WHERE t.room_id = p_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_room_team_budgets(UUID) FROM PUBLIC, anon, authenticated;

-- 7. RPC: Manual custom-bid sale (host-only, atomic)
CREATE OR REPLACE FUNCTION public.manual_sell_player(
  p_room_id UUID,
  p_player_id UUID,
  p_team_id UUID,
  p_amount INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_player public.players%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_spent BIGINT;
  v_remaining BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_room
  FROM public.rooms
  WHERE id = p_room_id AND admin_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can sell players';
  END IF;

  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id AND room_id = p_room_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found in this room';
  END IF;

  IF v_player.status = 'sold' THEN
    RAISE EXCEPTION 'This player is already sold. Use Edit Sold Player to modify.';
  END IF;

  IF v_player.status = 'allocated' THEN
    RAISE EXCEPTION 'This player is randomly allocated. Undo the allocation before selling.';
  END IF;

  SELECT * INTO v_team
  FROM public.teams
  WHERE id = p_team_id AND room_id = p_room_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected team is not registered in this auction';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Bid amount must be a positive number';
  END IF;

  SELECT COALESCE(SUM(sold_price), 0)::BIGINT INTO v_spent
  FROM public.players
  WHERE room_id = p_room_id AND sold_to_team_id = p_team_id AND status = 'sold';

  v_remaining := v_team.budget::BIGINT - v_spent;
  IF p_amount > v_remaining THEN
    RAISE EXCEPTION 'Bid amount exceeds team remaining budget (₹%L available)', v_remaining;
  END IF;

  UPDATE public.players
  SET status = 'sold',
      sold_to_team_id = p_team_id,
      sold_price = p_amount,
      allocated_to_team_id = NULL,
      allocated_at = NULL,
      marked_unsold_at = NULL
  WHERE id = p_player_id;

  INSERT INTO public.bids (room_id, player_id, team_id, amount)
  VALUES (p_room_id, p_player_id, p_team_id, p_amount);

  UPDATE public.rooms
  SET current_player_id = CASE WHEN current_player_id = p_player_id THEN NULL ELSE current_player_id END,
      timer_end_at = NULL,
      timer_enabled = false,
      status = CASE WHEN status = 'lobby' THEN 'live' ELSE status END
  WHERE id = p_room_id;

  PERFORM public.recalculate_room_team_budgets(p_room_id);

  INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
  VALUES (
    p_room_id,
    p_player_id,
    v_uid,
    'manual_sale',
    jsonb_build_object('status', v_player.status, 'sold_to_team_id', v_player.sold_to_team_id, 'sold_price', v_player.sold_price),
    jsonb_build_object('status', 'sold', 'sold_to_team_id', p_team_id, 'sold_price', p_amount)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.manual_sell_player(UUID, UUID, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_sell_player(UUID, UUID, UUID, INTEGER) TO authenticated;

-- 8. RPC: Edit previously sold player's team, bid price, or both (host-only, atomic + audited)
CREATE OR REPLACE FUNCTION public.edit_sold_player(
  p_room_id UUID,
  p_player_id UUID,
  p_new_team_id UUID,
  p_new_amount INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_player public.players%ROWTYPE;
  v_new_team public.teams%ROWTYPE;
  v_target_spent_excluding_player BIGINT;
  v_target_available BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_room
  FROM public.rooms
  WHERE id = p_room_id AND admin_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can edit sold players';
  END IF;

  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id AND room_id = p_room_id
  FOR UPDATE;
  IF NOT FOUND OR v_player.status <> 'sold' THEN
    RAISE EXCEPTION 'Only sold players can be edited here';
  END IF;

  IF p_new_amount IS NULL OR p_new_amount <= 0 THEN
    RAISE EXCEPTION 'Bid price must be a positive number';
  END IF;

  -- Lock affected teams in deterministic order to avoid deadlocks
  PERFORM 1 FROM public.teams
  WHERE room_id = p_room_id AND id IN (v_player.sold_to_team_id, p_new_team_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_new_team
  FROM public.teams
  WHERE id = p_new_team_id AND room_id = p_room_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected team is not registered in this auction';
  END IF;

  SELECT COALESCE(SUM(sold_price), 0)::BIGINT INTO v_target_spent_excluding_player
  FROM public.players
  WHERE room_id = p_room_id
    AND status = 'sold'
    AND sold_to_team_id = p_new_team_id
    AND id <> p_player_id;

  v_target_available := v_new_team.budget::BIGINT - v_target_spent_excluding_player;
  IF p_new_amount > v_target_available THEN
    RAISE EXCEPTION 'Updated bid exceeds % remaining budget (₹%L available)', v_new_team.name, v_target_available;
  END IF;

  UPDATE public.players
  SET sold_to_team_id = p_new_team_id,
      sold_price = p_new_amount
  WHERE id = p_player_id;

  PERFORM public.recalculate_room_team_budgets(p_room_id);

  INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
  VALUES (
    p_room_id,
    p_player_id,
    v_uid,
    'edit_sale',
    jsonb_build_object('sold_to_team_id', v_player.sold_to_team_id, 'sold_price', v_player.sold_price),
    jsonb_build_object('sold_to_team_id', p_new_team_id, 'sold_price', p_new_amount)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.edit_sold_player(UUID, UUID, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_sold_player(UUID, UUID, UUID, INTEGER) TO authenticated;

-- 9. RPC: Mark player unsold (preserves original slot_id & slot)
CREATE OR REPLACE FUNCTION public.mark_player_unsold(
  p_room_id UUID,
  p_player_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_player public.players%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id AND admin_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can mark players unsold';
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = p_player_id AND room_id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found in this room';
  END IF;

  UPDATE public.players
  SET status = 'unsold',
      marked_unsold_at = now(),
      sold_to_team_id = NULL,
      sold_price = NULL,
      allocated_to_team_id = NULL,
      allocated_at = NULL
  WHERE id = p_player_id;

  UPDATE public.rooms
  SET current_player_id = CASE WHEN current_player_id = p_player_id THEN NULL ELSE current_player_id END,
      timer_end_at = NULL,
      timer_enabled = false
  WHERE id = p_room_id;

  PERFORM public.recalculate_room_team_budgets(p_room_id);

  INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
  VALUES (
    p_room_id,
    p_player_id,
    v_uid,
    'mark_unsold',
    jsonb_build_object('status', v_player.status, 'sold_to_team_id', v_player.sold_to_team_id, 'sold_price', v_player.sold_price, 'allocated_to_team_id', v_player.allocated_to_team_id),
    jsonb_build_object('status', 'unsold', 'marked_unsold_at', now())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_player_unsold(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_player_unsold(UUID, UUID) TO authenticated;

-- 10. RPC: Return player to auction pool (clears sold/unsold/allocated status safely)
CREATE OR REPLACE FUNCTION public.return_player_to_pool(
  p_room_id UUID,
  p_player_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_player public.players%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id AND admin_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can return players to the pool';
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = p_player_id AND room_id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found in this room';
  END IF;

  UPDATE public.players
  SET status = 'unsold',
      marked_unsold_at = NULL,
      sold_to_team_id = NULL,
      sold_price = NULL,
      allocated_to_team_id = NULL,
      allocated_at = NULL
  WHERE id = p_player_id;

  UPDATE public.rooms
  SET current_player_id = CASE WHEN current_player_id = p_player_id THEN NULL ELSE current_player_id END
  WHERE id = p_room_id;

  IF v_player.status = 'sold' THEN
    DELETE FROM public.bids WHERE room_id = p_room_id AND player_id = p_player_id;
  END IF;

  PERFORM public.recalculate_room_team_budgets(p_room_id);

  INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
  VALUES (
    p_room_id,
    p_player_id,
    v_uid,
    'return_to_pool',
    jsonb_build_object('status', v_player.status, 'sold_to_team_id', v_player.sold_to_team_id, 'sold_price', v_player.sold_price, 'allocated_to_team_id', v_player.allocated_to_team_id),
    jsonb_build_object('status', 'unsold', 'marked_unsold_at', NULL)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.return_player_to_pool(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_player_to_pool(UUID, UUID) TO authenticated;

-- 11. RPC: Apply random allocation of unsold players (atomic, no fake bid price, no budget deduction)
CREATE OR REPLACE FUNCTION public.apply_random_allocation(
  p_room_id UUID,
  p_allocations JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_item JSONB;
  v_player_id UUID;
  v_team_id UUID;
  v_player public.players%ROWTYPE;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id AND admin_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can distribute unsold players';
  END IF;

  IF p_allocations IS NULL OR jsonb_typeof(p_allocations) <> 'array' THEN
    RAISE EXCEPTION 'Invalid allocation payload';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    v_player_id := (v_item->>'player_id')::UUID;
    v_team_id := (v_item->>'team_id')::UUID;

    SELECT * INTO v_player
    FROM public.players
    WHERE id = v_player_id AND room_id = p_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Player % not found in this room', v_player_id;
    END IF;

    IF v_player.status <> 'unsold' OR v_player.sold_to_team_id IS NOT NULL OR v_player.allocated_to_team_id IS NOT NULL THEN
      RAISE EXCEPTION 'Player % is already sold or allocated and cannot be randomly distributed', v_player.name;
    END IF;

    PERFORM 1 FROM public.teams WHERE id = v_team_id AND room_id = p_room_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Team % does not belong to this room', v_team_id;
    END IF;

    UPDATE public.players
    SET status = 'allocated',
        allocated_to_team_id = v_team_id,
        allocated_at = now(),
        marked_unsold_at = NULL
    WHERE id = v_player_id;

    INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
    VALUES (
      p_room_id,
      v_player_id,
      v_uid,
      'random_allocate',
      jsonb_build_object('status', v_player.status, 'allocated_to_team_id', NULL),
      jsonb_build_object('status', 'allocated', 'allocated_to_team_id', v_team_id)
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_random_allocation(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_random_allocation(UUID, JSONB) TO authenticated;

-- 12. RPC: Undo or reassign a randomly allocated player (host-only)
CREATE OR REPLACE FUNCTION public.update_random_allocation(
  p_room_id UUID,
  p_player_id UUID,
  p_new_team_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_player public.players%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id AND admin_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can update allocations';
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = p_player_id AND room_id = p_room_id FOR UPDATE;
  IF NOT FOUND OR v_player.status <> 'allocated' THEN
    RAISE EXCEPTION 'Only randomly allocated players can be adjusted here';
  END IF;

  IF p_new_team_id IS NULL THEN
    UPDATE public.players
    SET status = 'unsold',
        allocated_to_team_id = NULL,
        allocated_at = NULL,
        marked_unsold_at = now()
    WHERE id = p_player_id;

    INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
    VALUES (
      p_room_id, p_player_id, v_uid, 'undo_allocation',
      jsonb_build_object('status', 'allocated', 'allocated_to_team_id', v_player.allocated_to_team_id),
      jsonb_build_object('status', 'unsold', 'allocated_to_team_id', NULL)
    );
  ELSE
    PERFORM 1 FROM public.teams WHERE id = p_new_team_id AND room_id = p_room_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected team is not registered in this auction';
    END IF;

    UPDATE public.players
    SET allocated_to_team_id = p_new_team_id,
        allocated_at = now()
    WHERE id = p_player_id;

    INSERT INTO public.auction_audit_logs (room_id, player_id, actor_id, action, previous_data, new_data)
    VALUES (
      p_room_id, p_player_id, v_uid, 'reassign_allocation',
      jsonb_build_object('allocated_to_team_id', v_player.allocated_to_team_id),
      jsonb_build_object('allocated_to_team_id', p_new_team_id)
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_random_allocation(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_random_allocation(UUID, UUID, UUID) TO authenticated;

-- 13. RPC: Safely update team budget (validates >= already spent)
CREATE OR REPLACE FUNCTION public.update_team_budget(
  p_room_id UUID,
  p_team_id UUID,
  p_new_budget INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_team public.teams%ROWTYPE;
  v_spent BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id AND admin_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can update team budgets';
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id AND room_id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found in this room';
  END IF;

  IF p_new_budget IS NULL OR p_new_budget < 0 THEN
    RAISE EXCEPTION 'Budget must be zero or greater';
  END IF;

  SELECT COALESCE(SUM(sold_price), 0)::BIGINT INTO v_spent
  FROM public.players
  WHERE room_id = p_room_id AND status = 'sold' AND sold_to_team_id = p_team_id;

  IF p_new_budget < v_spent THEN
    RAISE EXCEPTION 'New budget (₹%L) cannot be less than already spent (₹%L)', p_new_budget, v_spent;
  END IF;

  UPDATE public.teams SET budget = p_new_budget WHERE id = p_team_id;
  PERFORM public.recalculate_room_team_budgets(p_room_id);

  INSERT INTO public.auction_audit_logs (room_id, actor_id, action, previous_data, new_data)
  VALUES (
    p_room_id, v_uid, 'update_budget',
    jsonb_build_object('team_id', p_team_id, 'budget', v_team.budget),
    jsonb_build_object('team_id', p_team_id, 'budget', p_new_budget)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_team_budget(UUID, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_team_budget(UUID, UUID, INTEGER) TO authenticated;

-- 14. Realtime publication for new tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['slots', 'auction_audit_logs'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- 15. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';

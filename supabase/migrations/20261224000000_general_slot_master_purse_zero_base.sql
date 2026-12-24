-- =============================================================================
-- AucHere — Safe Additive Migration:
-- 1. Allow ₹0 minimum base_price, sold_price, and bid amount (never negative)
-- 2. Add atomic host-only RPC: update_all_team_budgets (Master Purse Setting)
-- Idempotent: safe to run multiple times without modifying existing records.
-- =============================================================================

-- 1. Drop any strict "> 0" CHECK constraints on base_price, sold_price, and bids.amount
--    and replace them with ">= 0" constraints so ₹0 players & sales are allowed
--    while negative amounts stay strictly blocked.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname, rel.relname, pg_get_constraintdef(con.oid) AS def
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND con.contype = 'c'
      AND (
        (rel.relname = 'players' AND (pg_get_constraintdef(con.oid) ILIKE '%base_price%' OR pg_get_constraintdef(con.oid) ILIKE '%sold_price%'))
        OR (rel.relname = 'bids' AND pg_get_constraintdef(con.oid) ILIKE '%amount%')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', r.relname, r.conname);
  END LOOP;
END $$;

ALTER TABLE public.players
  ADD CONSTRAINT players_base_price_non_negative CHECK (base_price >= 0);

ALTER TABLE public.players
  ADD CONSTRAINT players_sold_price_non_negative CHECK (sold_price IS NULL OR sold_price >= 0);

ALTER TABLE public.bids
  ADD CONSTRAINT bids_amount_non_negative CHECK (amount >= 0);

-- 2. Update direct bid INSERT policy so room admin can also record ₹0 sales
DROP POLICY IF EXISTS "Room admin can insert bids" ON public.bids;
CREATE POLICY "Room admin can insert bids"
  ON public.bids FOR INSERT TO authenticated
  WITH CHECK (
    amount >= 0
    AND EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = bids.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

-- 3. Update manual_sell_player to allow p_amount >= 0 (negative values still rejected)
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

  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION 'Bid amount cannot be negative';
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

-- 4. Update edit_sold_player to allow p_new_amount >= 0 (negative values still rejected)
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

  IF p_new_amount IS NULL OR p_new_amount < 0 THEN
    RAISE EXCEPTION 'Bid price cannot be negative';
  END IF;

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

-- 5. Update host_sell_player (legacy RPC) to allow p_amount >= 0 when base_price is 0
CREATE OR REPLACE FUNCTION public.host_sell_player(
  p_room_id UUID,
  p_player_id UUID,
  p_team_id UUID,
  p_amount INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_player public.players%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_spent BIGINT;
  v_remaining BIGINT;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Sign in is required to sell a player';
  END IF;

  SELECT * INTO v_room
  FROM public.rooms
  WHERE id = p_room_id AND admin_id = (SELECT auth.uid())
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only this room host can sell players';
  END IF;

  IF v_room.auction_mode <> 'host' THEN
    RAISE EXCEPTION 'Switch the room to Host Controlled mode before selling';
  END IF;

  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id AND room_id = p_room_id
  FOR UPDATE;
  IF NOT FOUND OR v_player.status <> 'bidding' OR v_room.current_player_id IS DISTINCT FROM p_player_id THEN
    RAISE EXCEPTION 'The selected player is not the active auction player';
  END IF;

  SELECT * INTO v_team
  FROM public.teams
  WHERE id = p_team_id AND room_id = p_room_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose a team registered in this auction';
  END IF;

  IF p_amount IS NULL OR p_amount < v_player.base_price OR p_amount < 0 THEN
    RAISE EXCEPTION 'The bid must be at least the player base price';
  END IF;

  SELECT COALESCE(SUM(sold_price), 0)::BIGINT INTO v_spent
  FROM public.players
  WHERE room_id = p_room_id AND sold_to_team_id = p_team_id AND status = 'sold';
  v_remaining := v_team.budget::BIGINT - v_spent;
  IF p_amount > v_remaining THEN
    RAISE EXCEPTION 'This bid exceeds the team remaining purse';
  END IF;

  UPDATE public.players
  SET status = 'sold', sold_to_team_id = p_team_id, sold_price = p_amount
  WHERE id = p_player_id;

  UPDATE public.teams
  SET remaining_budget = (v_remaining - p_amount)::INTEGER
  WHERE id = p_team_id;

  INSERT INTO public.bids (room_id, player_id, team_id, amount)
  VALUES (p_room_id, p_player_id, p_team_id, p_amount);

  UPDATE public.rooms
  SET current_player_id = NULL, timer_end_at = NULL
  WHERE id = p_room_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.host_sell_player(UUID, UUID, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.host_sell_player(UUID, UUID, UUID, INTEGER) TO authenticated;

-- 6. New atomic host-only RPC: Master Purse Setting (update ALL existing teams' budgets)
--    Blocks the entire update if ANY team has already spent more than p_new_budget
--    and lists every affected team name and spent amount in the error message.
CREATE OR REPLACE FUNCTION public.update_all_team_budgets(
  p_room_id UUID,
  p_new_budget INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_team_count INTEGER := 0;
  v_conflicts TEXT := '';
  v_rec RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id AND admin_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the room host can update team budgets';
  END IF;

  IF p_new_budget IS NULL OR p_new_budget < 0 THEN
    RAISE EXCEPTION 'Purse amount must be zero or greater';
  END IF;

  -- Lock all teams in deterministic order to avoid deadlocks with simultaneous sales
  PERFORM 1 FROM public.teams
  WHERE room_id = p_room_id
  ORDER BY id
  FOR UPDATE;

  SELECT COUNT(*)::INTEGER INTO v_team_count
  FROM public.teams
  WHERE room_id = p_room_id;

  IF v_team_count = 0 THEN
    RAISE EXCEPTION 'No teams exist in this room yet';
  END IF;

  -- Check every team's spent amount before updating anything
  FOR v_rec IN
    SELECT
      t.name,
      COALESCE((
        SELECT SUM(p.sold_price)::BIGINT
        FROM public.players p
        WHERE p.room_id = p_room_id
          AND p.status = 'sold'
          AND p.sold_to_team_id = t.id
      ), 0) AS spent
    FROM public.teams t
    WHERE t.room_id = p_room_id
    ORDER BY t.name
  LOOP
    IF p_new_budget < v_rec.spent THEN
      IF v_conflicts <> '' THEN
        v_conflicts := v_conflicts || ', ';
      END IF;
      v_conflicts := v_conflicts || format('%s (spent ₹%sL)', v_rec.name, v_rec.spent);
    END IF;
  END LOOP;

  IF v_conflicts <> '' THEN
    RAISE EXCEPTION 'Cannot set all teams purse to ₹%L because these teams have already spent more: %', p_new_budget, v_conflicts;
  END IF;

  UPDATE public.teams
  SET budget = p_new_budget
  WHERE room_id = p_room_id;

  PERFORM public.recalculate_room_team_budgets(p_room_id);

  INSERT INTO public.auction_audit_logs (room_id, actor_id, action, previous_data, new_data)
  VALUES (
    p_room_id,
    v_uid,
    'update_all_budgets',
    NULL,
    jsonb_build_object('budget', p_new_budget, 'teams_updated', v_team_count)
  );

  RETURN v_team_count;
END;
$$;

REVOKE ALL ON FUNCTION public.update_all_team_budgets(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_all_team_budgets(UUID, INTEGER) TO authenticated;

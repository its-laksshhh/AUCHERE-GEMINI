DROP POLICY IF EXISTS "Team owners can place bids" ON public.bids;
CREATE POLICY "Team owners can place bids outside host mode"
ON public.bids
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.teams AS t
    JOIN public.rooms AS r ON r.id = t.room_id
    WHERE t.id = bids.team_id
      AND t.room_id = bids.room_id
      AND t.user_id = (select auth.uid())
      AND r.auction_mode <> 'host'
  )
);

DROP POLICY IF EXISTS "Users can update own team" ON public.teams;

CREATE OR REPLACE FUNCTION public.host_sell_player(
  p_room_id uuid,
  p_player_id uuid,
  p_team_id uuid,
  p_amount integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_player public.players%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_spent bigint;
  v_remaining bigint;
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Sign in is required to sell a player';
  END IF;

  SELECT * INTO v_room
  FROM public.rooms
  WHERE id = p_room_id AND admin_id = (select auth.uid())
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

  IF p_amount IS NULL OR p_amount < v_player.base_price OR p_amount <= 0 THEN
    RAISE EXCEPTION 'The bid must be at least the player base price';
  END IF;

  SELECT COALESCE(sum(sold_price), 0)::bigint INTO v_spent
  FROM public.players
  WHERE room_id = p_room_id AND sold_to_team_id = p_team_id AND status = 'sold';
  v_remaining := v_team.budget::bigint - v_spent;
  IF p_amount > v_remaining THEN
    RAISE EXCEPTION 'This bid exceeds the team remaining purse';
  END IF;

  UPDATE public.players
  SET status = 'sold', sold_to_team_id = p_team_id, sold_price = p_amount
  WHERE id = p_player_id;

  UPDATE public.teams
  SET remaining_budget = (v_remaining - p_amount)::integer
  WHERE id = p_team_id;

  INSERT INTO public.bids (room_id, player_id, team_id, amount)
  VALUES (p_room_id, p_player_id, p_team_id, p_amount);

  UPDATE public.rooms
  SET current_player_id = NULL, timer_end_at = NULL
  WHERE id = p_room_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.host_sell_player(uuid, uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.host_sell_player(uuid, uuid, uuid, integer) TO authenticated;
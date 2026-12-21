-- =============================================================================
-- AucHere — Complete Supabase Schema, Hardened RLS, Triggers, RPC & Realtime
-- Run this entire script in your new Supabase project's SQL Editor.
-- Also enable Anonymous Sign-Ins in:
--   Authentication -> Providers -> Anonymous Sign-Ins
-- =============================================================================

-- 1. Helper trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Tables
CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'live', 'paused', 'completed')),
  current_player_id UUID,
  timer_duration INTEGER NOT NULL DEFAULT 15 CHECK (timer_duration >= 5 AND timer_duration <= 120),
  timer_enabled BOOLEAN NOT NULL DEFAULT true,
  timer_end_at TIMESTAMPTZ DEFAULT NULL,
  bid_increment INTEGER NOT NULL DEFAULT 200 CHECK (bid_increment > 0),
  auction_mode TEXT NOT NULL DEFAULT 'online' CHECK (auction_mode IN ('online', 'physical', 'host')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  logo_emoji TEXT DEFAULT '🏏',
  budget INTEGER NOT NULL DEFAULT 10000 CHECK (budget >= 0),
  remaining_budget INTEGER NOT NULL DEFAULT 10000 CHECK (remaining_budget >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  base_price INTEGER NOT NULL DEFAULT 200 CHECK (base_price > 0),
  slot INTEGER NOT NULL DEFAULT 1 CHECK (slot > 0),
  status TEXT NOT NULL DEFAULT 'unsold' CHECK (status IN ('unsold', 'bidding', 'sold', 'skipped')),
  sold_to_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  sold_price INTEGER CHECK (sold_price IS NULL OR sold_price > 0),
  image_url TEXT,
  batting_hand TEXT DEFAULT 'Right' CHECK (batting_hand IS NULL OR batting_hand IN ('Right', 'Left')),
  bowling_type TEXT DEFAULT NULL CHECK (bowling_type IS NULL OR bowling_type IN ('Fast', 'Medium', 'Spin')),
  bowling_arm TEXT DEFAULT NULL CHECK (bowling_arm IS NULL OR bowling_arm IN ('Right', 'Left')),
  is_wicketkeeper BOOLEAN DEFAULT false,
  player_role TEXT DEFAULT NULL CHECK (player_role IS NULL OR player_role IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Foreign key from rooms.current_player_id -> players.id (added after players table exists)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'rooms_current_player_fk'
  ) THEN
    ALTER TABLE public.rooms
      ADD CONSTRAINT rooms_current_player_fk
      FOREIGN KEY (current_player_id) REFERENCES public.players(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Helpful indexes for room queries and RLS policy checks
CREATE INDEX IF NOT EXISTS idx_rooms_admin_id ON public.rooms (admin_id);
CREATE INDEX IF NOT EXISTS idx_teams_room_id ON public.teams (room_id);
CREATE INDEX IF NOT EXISTS idx_teams_user_id ON public.teams (user_id);
CREATE INDEX IF NOT EXISTS idx_players_room_slot_name ON public.players (room_id, slot, name);
CREATE INDEX IF NOT EXISTS idx_players_sold_to_team_id ON public.players (sold_to_team_id);
CREATE INDEX IF NOT EXISTS idx_bids_room_created_at ON public.bids (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bids_player_id ON public.bids (player_id);

-- 4. Enable Row Level Security on every table
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies (authenticated users only; strict ownership & room admin checks)

-- Profiles
DROP POLICY IF EXISTS "Anyone can view profiles" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can view profiles" ON public.profiles;
CREATE POLICY "Authenticated users can view profiles"
  ON public.profiles FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- Rooms
DROP POLICY IF EXISTS "Anyone authenticated can view rooms" ON public.rooms;
CREATE POLICY "Anyone authenticated can view rooms"
  ON public.rooms FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can create rooms" ON public.rooms;
CREATE POLICY "Authenticated users can create rooms"
  ON public.rooms FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = admin_id);

DROP POLICY IF EXISTS "Admin can update own rooms" ON public.rooms;
CREATE POLICY "Admin can update own rooms"
  ON public.rooms FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = admin_id)
  WITH CHECK ((SELECT auth.uid()) = admin_id);

DROP POLICY IF EXISTS "Admin can delete own rooms" ON public.rooms;
CREATE POLICY "Admin can delete own rooms"
  ON public.rooms FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = admin_id);

-- Teams
-- Note: Direct team UPDATE is restricted to the room admin so team owners
-- cannot modify their own budget or remaining_budget from the client.
DROP POLICY IF EXISTS "Anyone in room can view teams" ON public.teams;
CREATE POLICY "Anyone in room can view teams"
  ON public.teams FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Users can create their team" ON public.teams;
CREATE POLICY "Users can create their team"
  ON public.teams FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own team" ON public.teams;

DROP POLICY IF EXISTS "Room admin can update teams" ON public.teams;
CREATE POLICY "Room admin can update teams"
  ON public.teams FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = teams.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = teams.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

-- Players
DROP POLICY IF EXISTS "Anyone can view players" ON public.players;
CREATE POLICY "Anyone can view players"
  ON public.players FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Room admin can manage players" ON public.players;
CREATE POLICY "Room admin can manage players"
  ON public.players FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = players.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Room admin can update players" ON public.players;
CREATE POLICY "Room admin can update players"
  ON public.players FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = players.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = players.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Room admin can delete players" ON public.players;
CREATE POLICY "Room admin can delete players"
  ON public.players FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = players.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

-- Bids
DROP POLICY IF EXISTS "Anyone can view bids" ON public.bids;
CREATE POLICY "Anyone can view bids"
  ON public.bids FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Team owners can place bids" ON public.bids;
DROP POLICY IF EXISTS "Team owners can place bids outside host mode" ON public.bids;
CREATE POLICY "Team owners can place bids outside host mode"
  ON public.bids FOR INSERT TO authenticated
  WITH CHECK (
    amount > 0
    AND EXISTS (
      SELECT 1
      FROM public.teams AS t
      JOIN public.rooms AS r ON r.id = t.room_id
      JOIN public.players AS p ON p.id = bids.player_id
      WHERE t.id = bids.team_id
        AND t.room_id = bids.room_id
        AND p.room_id = bids.room_id
        AND p.status = 'bidding'
        AND r.current_player_id = p.id
        AND t.user_id = (SELECT auth.uid())
        AND r.auction_mode <> 'host'
        AND bids.amount <= t.remaining_budget
    )
  );

DROP POLICY IF EXISTS "Room admin can delete bids" ON public.bids;
CREATE POLICY "Room admin can delete bids"
  ON public.bids FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms
      WHERE rooms.id = bids.room_id
        AND rooms.admin_id = (SELECT auth.uid())
    )
  );

-- 6. updated_at triggers
DROP TRIGGER IF EXISTS update_rooms_updated_at ON public.rooms;
CREATE TRIGGER update_rooms_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_teams_updated_at ON public.teams;
CREATE TRIGGER update_teams_updated_at
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_players_updated_at ON public.players;
CREATE TRIGGER update_players_updated_at
  BEFORE UPDATE ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 7. Auto-create profile row on new user creation (supports anonymous & email auth)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1))
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 8. Host-controlled player sale RPC (transactional, admin-only)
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

  IF p_amount IS NULL OR p_amount < v_player.base_price OR p_amount <= 0 THEN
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

-- 9. Enable Supabase Realtime publication for live auction sync
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bids', 'players', 'rooms', 'teams'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;


-- Timestamp update function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Rooms table
CREATE TABLE public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'live', 'paused', 'completed')),
  current_player_id UUID,
  timer_duration INTEGER NOT NULL DEFAULT 15,
  bid_increment INTEGER NOT NULL DEFAULT 200,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Teams table
CREATE TABLE public.teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  logo_emoji TEXT DEFAULT '🏏',
  budget INTEGER NOT NULL DEFAULT 10000,
  remaining_budget INTEGER NOT NULL DEFAULT 10000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, user_id)
);

-- Players table
CREATE TABLE public.players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  base_price INTEGER NOT NULL DEFAULT 200,
  slot INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'unsold' CHECK (status IN ('unsold', 'bidding', 'sold', 'skipped')),
  sold_to_team_id UUID REFERENCES public.teams(id),
  sold_price INTEGER,
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Add FK for current_player
ALTER TABLE public.rooms ADD CONSTRAINT rooms_current_player_fk FOREIGN KEY (current_player_id) REFERENCES public.players(id);

-- Bids table
CREATE TABLE public.bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Profiles table
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable RLS on all tables
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Anyone can view profiles" ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);

-- Rooms policies
CREATE POLICY "Anyone authenticated can view rooms" ON public.rooms FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can create rooms" ON public.rooms FOR INSERT TO authenticated WITH CHECK (auth.uid() = admin_id);
CREATE POLICY "Admin can update own rooms" ON public.rooms FOR UPDATE TO authenticated USING (auth.uid() = admin_id);
CREATE POLICY "Admin can delete own rooms" ON public.rooms FOR DELETE TO authenticated USING (auth.uid() = admin_id);

-- Teams policies
CREATE POLICY "Anyone in room can view teams" ON public.teams FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can create their team" ON public.teams FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own team" ON public.teams FOR UPDATE TO authenticated USING (auth.uid() = user_id);

-- Players policies
CREATE POLICY "Anyone can view players" ON public.players FOR SELECT TO authenticated USING (true);
CREATE POLICY "Room admin can manage players" ON public.players FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND admin_id = auth.uid())
);
CREATE POLICY "Room admin can update players" ON public.players FOR UPDATE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND admin_id = auth.uid())
);
CREATE POLICY "Room admin can delete players" ON public.players FOR DELETE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND admin_id = auth.uid())
);

-- Bids policies
CREATE POLICY "Anyone can view bids" ON public.bids FOR SELECT TO authenticated USING (true);
CREATE POLICY "Team owners can place bids" ON public.bids FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.teams WHERE id = team_id AND user_id = auth.uid())
);

-- Triggers
CREATE TRIGGER update_rooms_updated_at BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_teams_updated_at BEFORE UPDATE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_players_updated_at BEFORE UPDATE ON public.players FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.bids;
ALTER PUBLICATION supabase_realtime ADD TABLE public.players;
ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.teams;

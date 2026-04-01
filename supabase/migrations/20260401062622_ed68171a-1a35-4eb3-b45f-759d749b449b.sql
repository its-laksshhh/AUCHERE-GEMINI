ALTER TABLE public.players
  ADD COLUMN batting_hand text DEFAULT 'Right' CHECK (batting_hand IN ('Right', 'Left')),
  ADD COLUMN bowling_type text DEFAULT NULL CHECK (bowling_type IN ('Fast', 'Medium', 'Spin', NULL)),
  ADD COLUMN bowling_arm text DEFAULT NULL CHECK (bowling_arm IN ('Right', 'Left', NULL)),
  ADD COLUMN is_wicketkeeper boolean DEFAULT false,
  ADD COLUMN player_role text DEFAULT NULL CHECK (player_role IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper', NULL));
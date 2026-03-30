ALTER TABLE public.rooms ADD COLUMN timer_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.rooms ADD COLUMN auction_mode text NOT NULL DEFAULT 'online';
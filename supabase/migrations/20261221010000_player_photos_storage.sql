-- =============================================================================
-- AucHere — Safe Additive Migration: Player Photos Storage Bucket
-- Creates the public `player-photos` Supabase Storage bucket for direct device
-- image uploads (no changes to public.players or any existing data).
-- Idempotent: safe to re-run in Supabase SQL Editor.
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'player-photos',
  'player-photos',
  true,
  5242880, -- 5 MB max per photo
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access so player photos display cleanly for hosts and viewers
DROP POLICY IF EXISTS "Public read access for player photos" ON storage.objects;
CREATE POLICY "Public read access for player photos"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'player-photos');

-- Authenticated (including silent anonymous host sessions) can upload images
DROP POLICY IF EXISTS "Authenticated users can upload player photos" ON storage.objects;
CREATE POLICY "Authenticated users can upload player photos"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'player-photos');

-- Allow updating/deleting uploaded player photos in this bucket by the uploader
DROP POLICY IF EXISTS "Uploaders can delete own player photos" ON storage.objects;
CREATE POLICY "Uploaders can delete own player photos"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'player-photos' AND owner = (SELECT auth.uid()));

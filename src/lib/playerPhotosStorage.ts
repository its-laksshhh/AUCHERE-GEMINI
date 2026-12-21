import { supabase } from "@/integrations/supabase/client";

export const PLAYER_PHOTOS_BUCKET = "player-photos";
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export function validatePhotoFile(file: File): string | null {
  if (!ALLOWED_MIME_EXTENSIONS[file.type]) {
    return "Please choose a JPG, PNG, WebP, or GIF image.";
  }
  if (file.size <= 0) {
    return "Selected image file is empty.";
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return "Image must be 5 MB or smaller.";
  }
  return null;
}

/**
 * Uploads a player photo directly to Supabase Storage (never stored as a binary
 * in the players table) and returns its public URL.
 */
export async function uploadPlayerPhoto(roomId: string, file: File): Promise<string> {
  const validationError = validatePhotoFile(file);
  if (validationError) throw new Error(validationError);

  const ext = ALLOWED_MIME_EXTENSIONS[file.type];
  const uniqueId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const safeRoomId = roomId.replace(/[^a-zA-Z0-9-]/g, "");
  const objectPath = `${safeRoomId || "shared"}/${uniqueId}.${ext}`;

  const { error } = await supabase.storage
    .from(PLAYER_PHOTOS_BUCKET)
    .upload(objectPath, file, {
      cacheControl: "31536000",
      contentType: file.type,
      upsert: false,
    });

  if (error) {
    const msg = (error.message ?? "").toLowerCase();
    if (msg.includes("bucket") && msg.includes("not found")) {
      throw new Error(
        'Storage bucket "player-photos" is not set up yet. Run supabase/migrations/20261221010000_player_photos_storage.sql once in your Supabase SQL Editor to enable device photo uploads.'
      );
    }
    throw new Error(error.message || "Could not upload photo to storage.");
  }

  const { data } = supabase.storage.from(PLAYER_PHOTOS_BUCKET).getPublicUrl(objectPath);
  if (!data?.publicUrl) {
    throw new Error("Photo uploaded, but could not generate its public URL.");
  }
  return data.publicUrl;
}

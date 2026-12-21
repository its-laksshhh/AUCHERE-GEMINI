/**
 * Utilities for parsing, validating, converting, and caching player photo URLs
 * — including Google Drive sharing links (commonly exported by Google Forms),
 * Supabase Storage public URLs, and standard http(s) image URLs.
 */

export type ImageSourceType = "none" | "drive" | "storage" | "external";
export type ImageValidationStatus = "missing" | "valid" | "invalid";

export interface ParsedPlayerImage {
  /** Normalized URL safe to save in `players.image_url` (null if missing or invalid). */
  url: string | null;
  sourceType: ImageSourceType;
  status: ImageValidationStatus;
  driveFileId: string | null;
  /** Human-readable error when status === "invalid". */
  error: string | null;
  /** Optional raw input trimmed. */
  raw: string;
}

const DRIVE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/;

/**
 * In-memory cache of URL load results for the current session so ~250 players
 * don't repeatedly re-download or retry the same broken image URL across tabs.
 * Error entries expire after 30s so transient mobile network glitches recover
 * automatically without requiring a full page reload.
 */
const ERROR_CACHE_TTL_MS = 30_000;
const urlLoadCache = new Map<string, { state: "loaded" | "error"; ts: number }>();

export function getCachedImageState(url: string): "loaded" | "error" | undefined {
  const entry = urlLoadCache.get(url);
  if (!entry) return undefined;
  if (entry.state === "error" && Date.now() - entry.ts > ERROR_CACHE_TTL_MS) {
    urlLoadCache.delete(url);
    return undefined;
  }
  return entry.state;
}

export function setCachedImageState(url: string, state: "loaded" | "error"): void {
  urlLoadCache.set(url, { state, ts: Date.now() });
}

export function clearImageStateCache(url?: string): void {
  if (url) urlLoadCache.delete(url);
  else urlLoadCache.clear();
}

/**
 * Extracts a Google Drive file ID from common Google Drive / Google Forms URLs.
 * Returns `{ fileId, isDriveUrl, error }`.
 */
export function extractGoogleDriveFileId(input: string): {
  fileId: string | null;
  isDriveUrl: boolean;
  error: string | null;
} {
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { fileId: null, isDriveUrl: false, error: "Not a valid URL." };
  }

  const host = parsed.hostname.toLowerCase();
  const isGoogleDriveHost = host === "drive.google.com" || host === "drive.usercontent.google.com";
  const isGoogleDocsHost = host === "docs.google.com";
  const isGoogleUserContent =
    host === "lh3.googleusercontent.com" || host.endsWith(".googleusercontent.com");

  if (!isGoogleDriveHost && !isGoogleDocsHost && !isGoogleUserContent) {
    return { fileId: null, isDriveUrl: false, error: null };
  }

  // Folder links cannot be displayed as images
  if (/\/folders\//i.test(parsed.pathname)) {
    return {
      fileId: null,
      isDriveUrl: true,
      error: "This is a Google Drive folder link, not an image file. Share the individual photo file instead.",
    };
  }

  // Google Docs/Sheets/Forms/Slides document links aren't image files
  if (isGoogleDocsHost && /\/(document|spreadsheets|presentation|forms)\//i.test(parsed.pathname)) {
    return {
      fileId: null,
      isDriveUrl: true,
      error: "This is a Google Docs/Forms link, not an image file.",
    };
  }

  // Format 1: /file/d/<ID>/... or /file/u/0/d/<ID>/...
  const filePathMatch = parsed.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/i);
  if (filePathMatch?.[1]) {
    const id = filePathMatch[1];
    return DRIVE_ID_PATTERN.test(id)
      ? { fileId: id, isDriveUrl: true, error: null }
      : { fileId: null, isDriveUrl: true, error: "Invalid Google Drive file ID." };
  }

  // Format 2: lh3.googleusercontent.com/d/<ID>(=w400)?
  if (isGoogleUserContent) {
    const gucMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]+)/i);
    if (gucMatch?.[1]) {
      const id = gucMatch[1].split("=")[0];
      return DRIVE_ID_PATTERN.test(id)
        ? { fileId: id, isDriveUrl: true, error: null }
        : { fileId: null, isDriveUrl: true, error: "Invalid Google Drive image ID." };
    }
    // Plain direct googleusercontent image URL (already directly loadable)
    return { fileId: null, isDriveUrl: false, error: null };
  }

  // Format 3: ?id=<ID> (used by /open?id=, /uc?id=, /thumbnail?id=, docs.google.com/uc?id=)
  const idParam = parsed.searchParams.get("id")?.trim();
  if (idParam) {
    return DRIVE_ID_PATTERN.test(idParam)
      ? { fileId: idParam, isDriveUrl: true, error: null }
      : { fileId: null, isDriveUrl: true, error: "Invalid Google Drive file ID." };
  }

  // Format 4: /d/<ID>
  const genericDMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]+)/i);
  if (genericDMatch?.[1] && DRIVE_ID_PATTERN.test(genericDMatch[1])) {
    return { fileId: genericDMatch[1], isDriveUrl: true, error: null };
  }

  return {
    fileId: null,
    isDriveUrl: true,
    error: "Could not find a file ID in this Google Drive link. Use Share → Copy link for an image file.",
  };
}

/** Builds a sized Google Drive thumbnail URL (fast for ~250 player lists). */
export function buildDriveThumbnailUrl(fileId: string, widthPx = 800): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${widthPx}`;
}

/** Builds an alternative direct image URL on googleusercontent as a fallback. */
export function buildDriveFallbackUrl(fileId: string, widthPx = 800): string {
  return `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=w${widthPx}`;
}

/**
 * Validates and normalizes any player image input (blank, Google Drive link,
 * Supabase Storage URL, or direct http(s) URL).
 */
export function parsePlayerImageUrl(rawInput: string | null | undefined): ParsedPlayerImage {
  const raw = (rawInput ?? "").trim();
  if (!raw) {
    return { url: null, sourceType: "none", status: "missing", driveFileId: null, error: null, raw: "" };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return {
      url: null,
      sourceType: "none",
      status: "invalid",
      driveFileId: null,
      error: "Invalid image URL format (must start with https:// or http://).",
      raw,
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      url: null,
      sourceType: "none",
      status: "invalid",
      driveFileId: null,
      error: `Unsupported URL scheme "${parsed.protocol}" (use https:// or http://).`,
      raw,
    };
  }

  const drive = extractGoogleDriveFileId(raw);
  if (drive.isDriveUrl) {
    if (!drive.fileId) {
      return {
        url: null,
        sourceType: "drive",
        status: "invalid",
        driveFileId: null,
        error: drive.error || "Invalid Google Drive sharing link.",
        raw,
      };
    }
    return {
      url: buildDriveThumbnailUrl(drive.fileId, 1000),
      sourceType: "drive",
      status: "valid",
      driveFileId: drive.fileId,
      error: null,
      raw,
    };
  }

  const isStorage = parsed.pathname.includes("/storage/v1/object/");
  return {
    url: raw,
    sourceType: isStorage ? "storage" : "external",
    status: "valid",
    driveFileId: null,
    error: null,
    raw,
  };
}

/**
 * Returns ordered candidate URLs to render in an `<img>` element, sized for
 * the target slot so large rosters load lightweight thumbnails first.
 */
export function getImageCandidates(
  storedUrl: string | null | undefined,
  widthPx: number
): string[] {
  const parsed = parsePlayerImageUrl(storedUrl);
  if (!parsed.url) return [];
  if (parsed.driveFileId) {
    const candidates = [
      buildDriveFallbackUrl(parsed.driveFileId, widthPx),
      buildDriveThumbnailUrl(parsed.driveFileId, widthPx),
    ];
    if (widthPx >= 400) {
      candidates.push(
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(parsed.driveFileId)}&export=view`
      );
    }
    return candidates;
  }
  return [parsed.url];
}

export const DRIVE_ACCESS_ERROR_HINT =
  "Image could not be loaded. If it's a Google Drive link, set sharing to 'Anyone with the link' → Viewer (restricted files cannot be displayed without Drive API credentials), or upload the photo directly from your device.";

/**
 * Attempts to actually load an image URL in the browser (using `no-referrer`
 * and trying fallback candidates for Google Drive links).
 * Resolves to `{ ok, workingUrl, error }` — never fakes validity.
 */
export function probeImageAccessibility(
  storedUrl: string | null | undefined,
  widthPx = 400,
  timeoutMs = 8000
): Promise<{ ok: boolean; workingUrl: string | null; error: string | null }> {
  const parsed = parsePlayerImageUrl(storedUrl);
  if (!parsed.url) {
    return Promise.resolve({
      ok: false,
      workingUrl: null,
      error: parsed.error ?? "No image URL provided.",
    });
  }

  const candidates = getImageCandidates(parsed.url, widthPx);

  const tryCandidate = (url: string): Promise<boolean> =>
    new Promise((resolve) => {
      if (typeof Image === "undefined") {
        resolve(false);
        return;
      }
      const img = new Image();
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        setCachedImageState(url, ok ? "loaded" : "error");
        resolve(ok);
      };
      const timer = window.setTimeout(() => done(false), timeoutMs);
      img.referrerPolicy = "no-referrer";
      img.decoding = "async";
      img.onload = () => done(img.naturalWidth > 0);
      img.onerror = () => done(false);
      img.src = url;
    });

  return (async () => {
    for (const candidate of candidates) {
      const ok = await tryCandidate(candidate);
      if (ok) return { ok: true, workingUrl: candidate, error: null };
    }
    return {
      ok: false,
      workingUrl: null,
      error:
        parsed.sourceType === "drive"
          ? DRIVE_ACCESS_ERROR_HINT
          : "Image URL could not be loaded. Check that the link points directly to an accessible image.",
    };
  })();
}

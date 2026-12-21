import { describe, it, expect, vi, afterEach } from "vitest";
import {
  clearImageStateCache,
  extractGoogleDriveFileId,
  getCachedImageState,
  getImageCandidates,
  parsePlayerImageUrl,
  setCachedImageState,
} from "@/lib/playerImages";
import { validatePlayersCsv } from "@/lib/csvPlayers";

const SAMPLE_ID = "1aBcDeFgHiJkLmNoPqRsTuVwXyZ_01234";

describe("Google Drive & player image URL support", () => {
  afterEach(() => {
    clearImageStateCache();
    vi.useRealTimers();
  });

  it("extracts file IDs from all supported Google Drive / Google Forms URL formats", () => {
    const formats = [
      `https://drive.google.com/file/d/${SAMPLE_ID}/view?usp=sharing`,
      `https://drive.google.com/file/u/0/d/${SAMPLE_ID}/view`,
      `https://drive.google.com/open?id=${SAMPLE_ID}`,
      `https://drive.google.com/uc?id=${SAMPLE_ID}&export=view`,
      `https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w1000`,
      `https://docs.google.com/uc?export=download&id=${SAMPLE_ID}`,
      `https://lh3.googleusercontent.com/d/${SAMPLE_ID}=w400`,
    ];

    for (const url of formats) {
      const res = extractGoogleDriveFileId(url);
      expect(res.isDriveUrl).toBe(true);
      expect(res.fileId).toBe(SAMPLE_ID);
      expect(res.error).toBeNull();

      const parsed = parsePlayerImageUrl(url);
      expect(parsed.status).toBe("valid");
      expect(parsed.sourceType).toBe("drive");
      expect(parsed.url).toBe(`https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w1000`);
    }
  });

  it("serves direct lh3 URL first to skip Drive 302 redirects and adds download fallback for large views", () => {
    const smallCandidates = getImageCandidates(
      `https://drive.google.com/file/d/${SAMPLE_ID}/view?usp=drive_link`,
      200
    );
    expect(smallCandidates).toEqual([
      `https://lh3.googleusercontent.com/d/${SAMPLE_ID}=w200`,
      `https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w200`,
    ]);

    const largeCandidates = getImageCandidates(
      `https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w1000`,
      800
    );
    expect(largeCandidates).toEqual([
      `https://lh3.googleusercontent.com/d/${SAMPLE_ID}=w800`,
      `https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w800`,
      `https://drive.usercontent.google.com/download?id=${SAMPLE_ID}&export=view`,
    ]);
  });

  it("expires cached error entries after TTL while keeping loaded entries cached", () => {
    vi.useFakeTimers();
    const okUrl = "https://example.com/ok.jpg";
    const errUrl = "https://example.com/err.jpg";
    setCachedImageState(okUrl, "loaded");
    setCachedImageState(errUrl, "error");

    expect(getCachedImageState(okUrl)).toBe("loaded");
    expect(getCachedImageState(errUrl)).toBe("error");

    vi.advanceTimersByTime(31_000);
    expect(getCachedImageState(okUrl)).toBe("loaded");
    expect(getCachedImageState(errUrl)).toBeUndefined();
  });

  it("rejects Drive folders, non-image Google Docs links, unsafe schemes, and malformed URLs", () => {
    const invalid = [
      `https://drive.google.com/drive/folders/${SAMPLE_ID}`,
      `https://docs.google.com/document/d/${SAMPLE_ID}/edit`,
      "https://drive.google.com/file/d/short/view",
      "javascript:alert(1)",
      "data:image/png;base64,iVBORw0KGgo=",
      "not-a-url",
    ];
    for (const url of invalid) {
      const parsed = parsePlayerImageUrl(url);
      expect(parsed.status).toBe("invalid");
      expect(parsed.url).toBeNull();
      expect(parsed.error).toBeTruthy();
    }
  });

  it("recognizes Supabase Storage URLs and passes external http(s) URLs through", () => {
    const storageUrl =
      "https://juikivbvwmexmrxmgdnb.supabase.co/storage/v1/object/public/player-photos/room-1/abc.jpg";
    const storageParsed = parsePlayerImageUrl(storageUrl);
    expect(storageParsed.status).toBe("valid");
    expect(storageParsed.sourceType).toBe("storage");
    expect(storageParsed.url).toBe(storageUrl);

    const extUrl = "https://example.com/photo.png";
    const extParsed = parsePlayerImageUrl(extUrl);
    expect(extParsed.status).toBe("valid");
    expect(extParsed.sourceType).toBe("external");
    expect(extParsed.url).toBe(extUrl);
  });

  it("imports Boys CSV with Google Drive photo links, missing links, and invalid links", () => {
    const csv = [
      "name,category,base_price,batting_hand,player_role,bowling_type,bowling_arm,is_wicketkeeper,image_url",
      `Rahul Sharma,Batsman,200,Right,Batsman,,,No,https://drive.google.com/file/d/${SAMPLE_ID}/view?usp=sharing`,
      "Aman Verma,Bowler,150,,,,,,",
      `Karan Patel,All-Rounder,250,,,,,,https://drive.google.com/drive/folders/${SAMPLE_ID}`,
    ].join("\n");

    const summary = validatePlayersCsv(csv, "boys", new Set());
    expect(summary.total).toBe(3);
    expect(summary.valid).toBe(3);
    expect(summary.validImages).toBe(1);
    expect(summary.missingImages).toBe(1);
    expect(summary.invalidImages).toBe(1);
    expect(summary.detectedImageHeader).toBe("image_url");

    expect(summary.rows[0].data?.gender).toBe("boys");
    expect(summary.rows[0].data?.image_url).toBe(
      `https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w1000`
    );
    expect(summary.rows[1].data?.image_url).toBeNull();
    expect(summary.rows[2].data?.image_url).toBeNull();
    expect(summary.rows[2].imageStatus).toBe("invalid");
    expect(summary.rows[2].warnings.some((w) => w.includes("folder link"))).toBe(true);
  });

  it("imports Girls CSV using a Google Forms photo header alias and keeps empty fields null", () => {
    const csv = [
      "name,base_price,Upload your passport photo (File responses)",
      `Ananya Rao,200,https://drive.google.com/open?id=${SAMPLE_ID}`,
      "Priya Nair,300,",
    ].join("\n");

    const summary = validatePlayersCsv(csv, "girls", new Set());
    expect(summary.detectedImageHeader).toBe("Upload your passport photo (File responses)");
    expect(summary.rows[0].data?.gender).toBe("girls");
    expect(summary.rows[0].data?.image_url).toBe(
      `https://drive.google.com/thumbnail?id=${SAMPLE_ID}&sz=w1000`
    );
    expect(summary.rows[0].data?.category).toBeNull();
    expect(summary.rows[1].data?.image_url).toBeNull();
    expect(summary.rows[1].imageStatus).toBe("missing");
  });

  it("keeps existing CSV imports without any image column working normally", () => {
    const csv = ["name,base_price,category", "Rohit,500,Batsman"].join("\n");
    const summary = validatePlayersCsv(csv, "boys", new Set());
    expect(summary.valid).toBe(1);
    expect(summary.detectedImageHeader).toBeNull();
    expect(summary.missingImages).toBe(1);
    expect(summary.rows[0].data?.image_url).toBeNull();
  });
});

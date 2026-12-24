import type { TablesInsert } from "@/integrations/supabase/types";
import {
  parsePlayerImageUrl,
  type ImageSourceType,
  type ImageValidationStatus,
} from "@/lib/playerImages";

export type PlayerGender = "boys" | "girls";

/**
 * Exact CSV columns matching the Add Player form fields & public.players schema.
 * Empty cells for optional fields remain null (never assigned defaults).
 */
export const CSV_HEADERS = [
  "name",
  "category",
  "base_price",
  "batting_hand",
  "player_role",
  "bowling_type",
  "bowling_arm",
  "is_wicketkeeper",
  "image_url",
] as const;

export type CsvColumn = (typeof CSV_HEADERS)[number];

export interface CsvFieldLegendItem {
  column: CsvColumn;
  required: boolean;
  allowedValues: string;
  aliases: string;
  example: string;
}

export const CSV_FIELD_LEGEND: CsvFieldLegendItem[] = [
  {
    column: "name",
    required: true,
    allowedValues: "Any non-empty player name (unique per Boys/Girls category)",
    aliases: "—",
    example: "Rahul Sharma",
  },
  {
    column: "category",
    required: false,
    allowedValues: "Batsman, Bowler, All-Rounder, Wicket-Keeper (blank = unselected)",
    aliases: "All rounder, Allrounder, Wicket keeper, Wicketkeeper, WK",
    example: "Batsman",
  },
  {
    column: "base_price",
    required: true,
    allowedValues: "Non-negative whole number in Lakhs (e.g. 0 or 200)",
    aliases: "—",
    example: "200",
  },
  {
    column: "batting_hand",
    required: false,
    allowedValues: "Right, Left (blank = unselected)",
    aliases: "Right Handed, Right-handed, RHB, Left Handed, Left-handed, LHB",
    example: "Right",
  },
  {
    column: "player_role",
    required: false,
    allowedValues: "Batsman, Bowler, All-rounder, Wicketkeeper (blank = unselected)",
    aliases: "All rounder, Allrounder, Wicket-keeper, Wicket keeper, WK",
    example: "All-rounder",
  },
  {
    column: "bowling_type",
    required: false,
    allowedValues: "Fast, Medium, Spin (blank = unselected)",
    aliases: "Pace, Medium Pace, Medium Pacer, Fast-Medium, Spinner",
    example: "Spin",
  },
  {
    column: "bowling_arm",
    required: false,
    allowedValues: "Right, Left (blank = unselected)",
    aliases: "Right-arm, Right arm, Left-arm, Left arm",
    example: "Left",
  },
  {
    column: "is_wicketkeeper",
    required: false,
    allowedValues: "Yes, No (blank = unselected)",
    aliases: "True, False, Y, N, 1, 0, WK",
    example: "No",
  },
  {
    column: "image_url",
    required: false,
    allowedValues: "Direct http(s) image URL or Google Drive sharing link (Anyone with the link → Viewer). Blank = placeholder",
    aliases: "photo_url, photo, player_photo, image, picture, photo_link, drive_link (or Google Forms upload column)",
    example: "https://drive.google.com/file/d/FILE_ID/view",
  },
];

const CATEGORY_OPTIONS = ["Batsman", "Bowler", "All-Rounder", "Wicket-Keeper"] as const;
const BATTING_HAND_OPTIONS = ["Right", "Left"] as const;
const PLAYER_ROLE_OPTIONS = ["Batsman", "Bowler", "All-rounder", "Wicketkeeper"] as const;
const BOWLING_TYPE_OPTIONS = ["Fast", "Medium", "Spin"] as const;
const BOWLING_ARM_OPTIONS = ["Right", "Left"] as const;

export interface ParsedCsvRow {
  rowNumber: number;
  raw: Record<CsvColumn, string>;
  data: Omit<TablesInsert<"players">, "room_id"> | null;
  errors: string[];
  warnings: string[];
  isDuplicateInFile: boolean;
  isDuplicateInDb: boolean;
  status: "valid" | "duplicate" | "invalid";
  imageStatus: ImageValidationStatus;
  imageSourceType: ImageSourceType;
  imageError: string | null;
  driveFileId: string | null;
}

export interface CsvValidationSummary {
  total: number;
  valid: number;
  duplicates: number;
  invalid: number;
  validImages: number;
  invalidImages: number;
  missingImages: number;
  detectedImageHeader: string | null;
  missingHeaders: string[];
  rows: ParsedCsvRow[];
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Detects Excel binary workbooks (.xlsx ZIP or legacy .xls OLE2) even when renamed to .csv.
 */
export function isExcelBinaryFile(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // .xlsx / Office Open XML (ZIP archive: "PK\x03\x04")
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return true;
  }
  // Legacy .xls (OLE2 compound binary: D0 CF 11 E0)
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return true;
  }
  return false;
}

function buildLegendLines(): string[] {
  return [
    "",
    "# LEGEND / ALLOWED KEYWORDS (lines starting with # are automatically ignored during import)",
    "# Leave optional cells BLANK to keep them unselected (do NOT enter N/A or false unless intended).",
    "# FORMAT TIP: Always save/export as 'CSV UTF-8 (Comma delimited) (.csv)', NOT Excel (.xlsx).",
    ...CSV_FIELD_LEGEND.map(
      (item) =>
        `# ${item.column} | ${item.required ? "REQUIRED" : "OPTIONAL"} | Allowed: ${item.allowedValues}${
          item.aliases !== "—" ? ` | Aliases: ${item.aliases}` : ""
        }`
    ),
  ];
}

export function generateCsvTemplate(gender: PlayerGender): string {
  const headerLine = CSV_HEADERS.join(",");
  const sampleRows =
    gender === "boys"
      ? [
          ["Rahul Sharma", "Batsman", "200", "Right", "Batsman", "Fast", "Right", "No", ""],
          ["Aman Verma", "All-Rounder", "300", "Left", "", "", "", "", ""],
          ["Karan Patel", "Bowler", "200", "", "Bowler", "Spin", "Left", "", ""],
        ]
      : [
          ["Ananya Rao", "Batsman", "200", "Right", "Batsman", "", "", "No", ""],
          ["Priya Nair", "All-Rounder", "300", "Left", "All-rounder", "Medium", "Right", "", ""],
          ["Meera Joshi", "Wicket-Keeper", "200", "", "Wicketkeeper", "", "", "Yes", ""],
        ];

  return [
    headerLine,
    ...sampleRows.map((row) => row.map(escapeCsvCell).join(",")),
    ...buildLegendLines(),
  ].join("\n");
}

export function downloadCsvTemplate(gender: PlayerGender): void {
  const content = generateCsvTemplate(gender);
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = gender === "boys" ? "boys_players_template.csv" : "girls_players_template.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * RFC-4180 compliant CSV parser handling quotes, escaped quotes, embedded commas,
 * CRLF/LF line endings, and UTF-8 BOM.
 */
export function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (clean[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, "_");
}

function matchOption<T extends string>(
  raw: string,
  options: readonly T[],
  fieldLabel: string,
  errors: string[],
  aliases?: Record<string, T>
): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null; // Empty cell MUST stay null (unselected)

  const lower = trimmed.toLowerCase();
  if (aliases && lower in aliases) return aliases[lower];

  const match = options.find((opt) => opt.toLowerCase() === lower);
  if (match) return match;

  errors.push(`Invalid ${fieldLabel} "${trimmed}" (allowed: ${options.join(", ")})`);
  return null;
}

function parseOptionalBoolean(raw: string, errors: string[]): boolean | null {
  const trimmed = raw.trim();
  if (!trimmed) return null; // Empty cell MUST stay null (unselected)
  const lower = trimmed.toLowerCase();
  if (["true", "yes", "y", "1", "wk"].includes(lower)) return true;
  if (["false", "no", "n", "0"].includes(lower)) return false;
  errors.push(`Invalid is_wicketkeeper "${trimmed}" (use Yes/No or True/False, or leave blank)`);
  return null;
}

const IMAGE_HEADER_ALIASES = new Set([
  "image_url",
  "photo_url",
  "player_photo",
  "player_photo_url",
  "photo",
  "image",
  "picture",
  "picture_url",
  "avatar",
  "avatar_url",
  "photo_link",
  "image_link",
  "drive_link",
  "upload_photo",
  "upload_your_photo",
  "player_image",
  "player_image_url",
]);

function detectImageHeaderIndex(headers: string[]): { index: number | undefined; headerName: string | null } {
  const normalized = headers.map((h) => ({ raw: h.trim(), norm: normalizeHeader(h) }));
  // 1) Prefer exact template column name
  const exactIdx = normalized.findIndex((h) => h.norm === "image_url");
  if (exactIdx !== -1) return { index: exactIdx, headerName: normalized[exactIdx].raw };
  // 2) Known aliases
  const aliasIdx = normalized.findIndex((h) => IMAGE_HEADER_ALIASES.has(h.norm));
  if (aliasIdx !== -1) return { index: aliasIdx, headerName: normalized[aliasIdx].raw };
  // 3) Fuzzy match for Google Forms export headers (e.g. "Upload your passport photo (File responses)")
  const fuzzyIdx = normalized.findIndex(
    (h) =>
      /(photo|picture|avatar|image)/.test(h.norm) &&
      !/(base|price|name|role|category|bowling|batting)/.test(h.norm)
  );
  if (fuzzyIdx !== -1) return { index: fuzzyIdx, headerName: normalized[fuzzyIdx].raw };
  return { index: undefined, headerName: null };
}

export function validatePlayersCsv(
  text: string,
  gender: PlayerGender,
  existingNamesInCategory: Set<string>
): CsvValidationSummary {
  const rawMatrix = parseCsvText(text);
  // Ignore comment/legend lines starting with "#"
  const matrix = rawMatrix.filter((r) => !(r[0] ?? "").trim().startsWith("#"));
  if (matrix.length === 0) {
    return {
      total: 0,
      valid: 0,
      duplicates: 0,
      invalid: 0,
      validImages: 0,
      invalidImages: 0,
      missingImages: 0,
      detectedImageHeader: null,
      missingHeaders: ["name", "base_price"],
      rows: [],
    };
  }

  const headerIndex = new Map<string, number>();
  matrix[0].forEach((h, idx) => headerIndex.set(normalizeHeader(h), idx));

  const detectedImage = detectImageHeaderIndex(matrix[0]);

  const missingHeaders = CSV_HEADERS.filter(
    (h) => (h === "name" || h === "base_price") && !headerIndex.has(h)
  );

  const seenInFile = new Set<string>();
  const rows: ParsedCsvRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const raw = {} as Record<CsvColumn, string>;
    for (const col of CSV_HEADERS) {
      const idx = col === "image_url" ? detectedImage.index : headerIndex.get(col);
      raw[col] = idx !== undefined ? (cells[idx] ?? "").trim() : "";
    }

    const errors: string[] = [];
    const warnings: string[] = [];

    // Required: name
    if (!raw.name) {
      errors.push("Missing required field: name");
    }

    // Required: base_price (non-negative integer, never defaulted when blank)
    let basePrice: number | null = null;
    if (!raw.base_price) {
      errors.push("Missing required field: base_price");
    } else if (!/^\d+$/.test(raw.base_price) || Number(raw.base_price) < 0) {
      errors.push(`Invalid base_price "${raw.base_price}" (must be 0 or a positive whole number)`);
    } else {
      basePrice = Number(raw.base_price);
    }

    // Optional fields — blank strictly remains null
    const category = matchOption(raw.category, CATEGORY_OPTIONS, "category", errors, {
      "all rounder": "All-Rounder",
      allrounder: "All-Rounder",
      "wicket keeper": "Wicket-Keeper",
      wicketkeeper: "Wicket-Keeper",
      wk: "Wicket-Keeper",
    });

    const battingHand = matchOption(raw.batting_hand, BATTING_HAND_OPTIONS, "batting_hand", errors, {
      "right handed": "Right",
      "right-handed": "Right",
      "right-hand": "Right",
      rhb: "Right",
      "left handed": "Left",
      "left-handed": "Left",
      "left-hand": "Left",
      lhb: "Left",
    });

    const playerRole = matchOption(raw.player_role, PLAYER_ROLE_OPTIONS, "player_role", errors, {
      "all rounder": "All-rounder",
      "all-rounder": "All-rounder",
      allrounder: "All-rounder",
      "wicket-keeper": "Wicketkeeper",
      "wicket keeper": "Wicketkeeper",
      wk: "Wicketkeeper",
    });

    const bowlingType = matchOption(raw.bowling_type, BOWLING_TYPE_OPTIONS, "bowling_type", errors, {
      pace: "Fast",
      "medium pace": "Medium",
      "medium pacer": "Medium",
      "fast-medium": "Medium",
      spinner: "Spin",
    });

    const bowlingArm = matchOption(raw.bowling_arm, BOWLING_ARM_OPTIONS, "bowling_arm", errors, {
      "right-arm": "Right",
      "right arm": "Right",
      "left-arm": "Left",
      "left arm": "Left",
    });

    const isWicketkeeper = parseOptionalBoolean(raw.is_wicketkeeper, errors);
    const parsedImage = parsePlayerImageUrl(raw.image_url);
    if (parsedImage.status === "invalid" && parsedImage.error) {
      // Keep the row importable with a default placeholder, but clearly report the bad photo link
      warnings.push(`Photo: ${parsedImage.error}`);
    }
    const imageUrl = parsedImage.url;

    const key = raw.name.toLowerCase();
    const isDuplicateInFile = Boolean(key && seenInFile.has(key));
    const isDuplicateInDb = Boolean(key && existingNamesInCategory.has(key));
    if (key) seenInFile.add(key);

    if (isDuplicateInFile) warnings.push("Duplicate player name inside this CSV");
    if (isDuplicateInDb) warnings.push(`Already exists in ${gender === "boys" ? "Boys" : "Girls"} players`);

    const isDuplicate = isDuplicateInFile || isDuplicateInDb;
    const status: ParsedCsvRow["status"] =
      errors.length > 0 ? "invalid" : isDuplicate ? "duplicate" : "valid";

    const data: Omit<TablesInsert<"players">, "room_id"> | null =
      errors.length === 0 && basePrice !== null
        ? {
            name: raw.name,
            gender,
            base_price: basePrice,
            slot: 0, // General Slot until host assigns to a specific slot
            slot_id: null,
            status: "unsold",
            category,
            batting_hand: battingHand,
            player_role: playerRole,
            bowling_type: bowlingType,
            bowling_arm: bowlingArm,
            is_wicketkeeper: isWicketkeeper,
            image_url: imageUrl,
          }
        : null;

    rows.push({
      rowNumber: i + 1,
      raw,
      data,
      errors,
      warnings,
      isDuplicateInFile,
      isDuplicateInDb,
      status,
      imageStatus: parsedImage.status,
      imageSourceType: parsedImage.sourceType,
      imageError: parsedImage.error,
      driveFileId: parsedImage.driveFileId,
    });
  }

  return {
    total: rows.length,
    valid: rows.filter((r) => r.status === "valid").length,
    duplicates: rows.filter((r) => r.status === "duplicate").length,
    invalid: rows.filter((r) => r.status === "invalid").length,
    validImages: rows.filter((r) => r.imageStatus === "valid").length,
    invalidImages: rows.filter((r) => r.imageStatus === "invalid").length,
    missingImages: rows.filter((r) => r.imageStatus === "missing").length,
    detectedImageHeader: detectedImage.headerName,
    missingHeaders,
    rows,
  };
}

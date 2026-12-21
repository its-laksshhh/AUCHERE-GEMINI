import { useState, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Upload, Download, AlertTriangle, CheckCircle2, Copy, X, ImageIcon } from "lucide-react";
import {
  CSV_FIELD_LEGEND,
  CSV_HEADERS,
  downloadCsvTemplate,
  isExcelBinaryFile,
  validatePlayersCsv,
  type CsvValidationSummary,
  type PlayerGender,
} from "@/lib/csvPlayers";
import { DRIVE_ACCESS_ERROR_HINT } from "@/lib/playerImages";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import type { Player } from "@/lib/auctionCalc";
import { formatCurrency, getGenderLabel } from "@/lib/auctionCalc";

interface Props {
  roomId: string;
  existingPlayers: Player[];
  onImported: () => void;
}

interface UploadState {
  gender: PlayerGender;
  fileName: string;
  summary: CsvValidationSummary;
}

const CHUNK_SIZE = 200;

export default function BulkCsvUpload({ roomId, existingPlayers, onImported }: Props) {
  const boysInputRef = useRef<HTMLInputElement>(null);
  const girlsInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<UploadState | null>(null);
  const [filterMode, setFilterMode] = useState<"all" | "valid" | "duplicate" | "invalid">("all");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [liveImageStatus, setLiveImageStatus] = useState<Record<number, "loading" | "loaded" | "error" | "missing">>({});
  const [lastResult, setLastResult] = useState<{ inserted: number; skippedInvalid: number; skippedDuplicate: number; failed: number; gender: PlayerGender } | null>(null);

  const existingByGender = useMemo(() => {
    const boys = new Set<string>();
    const girls = new Set<string>();
    for (const p of existingPlayers) {
      const key = p.name.trim().toLowerCase();
      if (p.gender === "girls") girls.add(key);
      else boys.add(key);
    }
    return { boys, girls };
  }, [existingPlayers]);

  const [fileError, setFileError] = useState<string | null>(null);

  const handleFileChange = async (gender: PlayerGender, file: File | null) => {
    if (!file) return;
    setLastResult(null);
    setFileError(null);
    setFilterMode("all");
    setLiveImageStatus({});
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (isExcelBinaryFile(bytes)) {
        const msg = `"${file.name}" is an Excel workbook (.xlsx/.xls), not a plain CSV text file. Open it in Excel or Google Sheets and export using File → Save As / Download → "CSV UTF-8 (Comma delimited) (.csv)".`;
        setPreview(null);
        setFileError(msg);
        toast.error("Excel file detected — export as CSV UTF-8 (.csv) first.");
        return;
      }

      const text = new TextDecoder("utf-8").decode(bytes);
      const summary = validatePlayersCsv(text, gender, existingByGender[gender]);
      if (summary.missingHeaders.length > 0) {
        const msg = `Missing required CSV header(s): ${summary.missingHeaders.join(", ")}. Make sure row 1 uses the exact column names from the sample template.`;
        setFileError(msg);
        toast.error(msg);
      }
      setPreview({ gender, fileName: file.name, summary });
    } catch {
      toast.error("Failed to read CSV file.");
    } finally {
      if (boysInputRef.current) boysInputRef.current.value = "";
      if (girlsInputRef.current) girlsInputRef.current.value = "";
    }
  };

  const confirmImport = async () => {
    if (!preview) return;
    const validRows = preview.summary.rows.filter((r) => r.status === "valid" && r.data);
    if (validRows.length === 0) {
      toast.error("No valid non-duplicate rows to import.");
      return;
    }

    setImporting(true);
    setProgress(0);
    let inserted = 0;
    let failed = 0;

    try {
      const totalChunks = Math.ceil(validRows.length / CHUNK_SIZE);
      for (let i = 0; i < totalChunks; i++) {
        const batch = validRows
          .slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
          .map((r) => ({ ...r.data!, room_id: roomId }));

        const { error } = await supabase.from("players").insert(batch);
        if (error) {
          failed += batch.length;
          toast.error(`Batch ${i + 1} failed: ${error.message}`);
        } else {
          inserted += batch.length;
        }
        setProgress(Math.round(((i + 1) / totalChunks) * 100));
      }

      const result = {
        inserted,
        skippedInvalid: preview.summary.invalid,
        skippedDuplicate: preview.summary.duplicates,
        failed,
        gender: preview.gender,
      };
      setLastResult(result);

      if (inserted > 0) {
        toast.success(`Imported ${inserted} ${preview.gender === "boys" ? "Boys" : "Girls"} player(s) to General Slot.`);
        onImported();
        setPreview(null);
      } else {
        toast.error("No players were imported. Check the errors above.");
      }
    } finally {
      setImporting(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    const list =
      filterMode === "all"
        ? preview.summary.rows
        : preview.summary.rows.filter((r) => r.status === filterMode);
    return list.slice(0, 200);
  }, [preview, filterMode]);

  const totalMatching = useMemo(() => {
    if (!preview) return 0;
    return filterMode === "all"
      ? preview.summary.rows.length
      : preview.summary.rows.filter((r) => r.status === filterMode).length;
  }, [preview, filterMode]);

  return (
    <div className="space-y-5">
      <div className="scoreboard-border rounded-xl p-5 space-y-2">
        <h3 className="font-display text-sm tracking-wider text-primary">BULK PLAYER UPLOAD</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Upload separate CSV files for Boys and Girls players. Imported players go directly into the{" "}
          <span className="text-foreground font-medium">General</span> slot until you assign them to a specific slot.
          Blank optional cells stay unselected (never filled with defaults). Google Drive sharing links in{" "}
          <span className="font-mono text-foreground">image_url</span> (or Google Forms photo columns) are automatically converted to direct images.
        </p>
        <p className="text-[11px] text-muted-foreground font-mono break-all pt-1">
          Headers: {CSV_HEADERS.join(", ")}
        </p>
      </div>

      {/* Two separate upload cards: Boys & Girls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Boys CSV */}
        <div className="scoreboard-border rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-display text-sm font-semibold text-accent tracking-wider">UPLOAD BOYS CSV</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                All rows automatically assigned to the Boys category
              </p>
            </div>
            <span className="text-xs font-display px-2 py-1 rounded bg-accent/15 text-accent">BOYS</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => downloadCsvTemplate("boys")}
            >
              <Download className="w-3.5 h-3.5 mr-1.5" /> Download Boys CSV Template
            </Button>
            <Button
              variant="neon"
              size="sm"
              className="text-xs"
              onClick={() => boysInputRef.current?.click()}
              disabled={importing}
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" /> Select Boys CSV
            </Button>
            <input
              ref={boysInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleFileChange("boys", e.target.files?.[0] ?? null)}
            />
          </div>
        </div>

        {/* Girls CSV */}
        <div className="scoreboard-border rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-display text-sm font-semibold text-pink-300 tracking-wider">UPLOAD GIRLS CSV</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                All rows automatically assigned to the Girls category
              </p>
            </div>
            <span className="text-xs font-display px-2 py-1 rounded bg-pink-500/15 text-pink-300">GIRLS</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => downloadCsvTemplate("girls")}
            >
              <Download className="w-3.5 h-3.5 mr-1.5" /> Download Girls CSV Template
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="text-xs"
              onClick={() => girlsInputRef.current?.click()}
              disabled={importing}
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" /> Select Girls CSV
            </Button>
            <input
              ref={girlsInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleFileChange("girls", e.target.files?.[0] ?? null)}
            />
          </div>
        </div>
      </div>

      {/* File format error */}
      {fileError && (
        <div className="scoreboard-border rounded-xl p-4 border-destructive/40 bg-destructive/10 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
          <div className="space-y-1 text-foreground/90">
            <p className="font-display text-destructive tracking-wider">INVALID FILE FORMAT</p>
            <p>{fileError}</p>
          </div>
        </div>
      )}

      {/* Field Legend / Key */}
      <div className="scoreboard-border rounded-xl p-5 space-y-3">
        <div>
          <h4 className="font-display text-xs tracking-wider text-secondary">
            CSV FIELD LEGEND & ALLOWED KEYWORDS
          </h4>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            This same legend is included at the bottom of both downloaded templates (lines starting with{" "}
            <span className="font-mono text-foreground">#</span> are automatically skipped during import).
          </p>
        </div>
        <div className="overflow-x-auto border border-border/50 rounded-lg">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/60 bg-muted/20 text-muted-foreground">
                <th className="text-left p-2.5 font-display text-[10px] tracking-wider">Column</th>
                <th className="text-left p-2.5 font-display text-[10px] tracking-wider">Rule</th>
                <th className="text-left p-2.5 font-display text-[10px] tracking-wider">Allowed Keywords</th>
                <th className="text-left p-2.5 font-display text-[10px] tracking-wider">Accepted Aliases</th>
                <th className="text-left p-2.5 font-display text-[10px] tracking-wider">Example</th>
              </tr>
            </thead>
            <tbody>
              {CSV_FIELD_LEGEND.map((item) => (
                <tr key={item.column} className="border-b border-border/30 last:border-0">
                  <td className="p-2.5 font-mono text-foreground font-medium whitespace-nowrap">{item.column}</td>
                  <td className="p-2.5 whitespace-nowrap">
                    <span className={`text-[10px] font-display px-1.5 py-0.5 rounded ${
                      item.required ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"
                    }`}>
                      {item.required ? "REQUIRED" : "OPTIONAL"}
                    </span>
                  </td>
                  <td className="p-2.5 text-foreground/90">{item.allowedValues}</td>
                  <td className="p-2.5 text-muted-foreground">{item.aliases}</td>
                  <td className="p-2.5 text-muted-foreground font-mono">{item.example}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Last import summary */}
      {lastResult && (
        <div className="scoreboard-border rounded-xl p-4 border-primary/30 space-y-1 text-xs">
          <p className="font-display text-primary tracking-wider">
            IMPORT SUMMARY ({lastResult.gender === "boys" ? "BOYS" : "GIRLS"})
          </p>
          <p className="text-foreground/90">
            Successfully imported: <strong className="text-neon-green">{lastResult.inserted}</strong>
            {" • "}Duplicates skipped: <strong className="text-secondary">{lastResult.skippedDuplicate}</strong>
            {" • "}Invalid rows skipped: <strong className="text-destructive">{lastResult.skippedInvalid}</strong>
            {lastResult.failed > 0 && (
              <>{" • "}Failed DB rows: <strong className="text-destructive">{lastResult.failed}</strong></>
            )}
          </p>
        </div>
      )}

      {/* Preview & Validation */}
      {preview && (
        <div className="scoreboard-border rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h4 className="font-display text-sm tracking-wider text-foreground">
                PREVIEW — {preview.gender === "boys" ? "BOYS" : "GIRLS"} CSV
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">{preview.fileName}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setPreview(null)} disabled={importing} className="h-7 text-xs">
              <X className="w-3.5 h-3.5 mr-1" /> Cancel
            </Button>
          </div>

          {/* Summary counts */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              onClick={() => setFilterMode("all")}
              className={`rounded-lg p-3 text-left border transition-colors ${filterMode === "all" ? "border-primary/40 bg-primary/10" : "border-border/50 bg-muted/40"}`}
            >
              <p className="text-[10px] font-display text-muted-foreground tracking-wider">TOTAL ROWS</p>
              <p className="text-lg font-display font-bold tabular-nums">{preview.summary.total}</p>
            </button>
            <button
              onClick={() => setFilterMode("valid")}
              className={`rounded-lg p-3 text-left border transition-colors ${filterMode === "valid" ? "border-primary/40 bg-primary/10" : "border-border/50 bg-muted/40"}`}
            >
              <p className="text-[10px] font-display text-neon-green tracking-wider">VALID</p>
              <p className="text-lg font-display font-bold text-neon-green tabular-nums">{preview.summary.valid}</p>
            </button>
            <button
              onClick={() => setFilterMode("duplicate")}
              className={`rounded-lg p-3 text-left border transition-colors ${filterMode === "duplicate" ? "border-secondary/40 bg-secondary/10" : "border-border/50 bg-muted/40"}`}
            >
              <p className="text-[10px] font-display text-secondary tracking-wider">DUPLICATES</p>
              <p className="text-lg font-display font-bold text-secondary tabular-nums">{preview.summary.duplicates}</p>
            </button>
            <button
              onClick={() => setFilterMode("invalid")}
              className={`rounded-lg p-3 text-left border transition-colors ${filterMode === "invalid" ? "border-destructive/40 bg-destructive/10" : "border-border/50 bg-muted/40"}`}
            >
              <p className="text-[10px] font-display text-destructive tracking-wider">INVALID</p>
              <p className="text-lg font-display font-bold text-destructive tabular-nums">{preview.summary.invalid}</p>
            </button>
          </div>

          {/* Photo summary banner */}
          <div className="rounded-lg bg-muted/40 border border-border/50 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-foreground/90">
              <ImageIcon className="w-3.5 h-3.5 text-primary shrink-0" />
              {preview.summary.detectedImageHeader ? (
                <>
                  Detected photo column: <span className="font-mono text-foreground">{preview.summary.detectedImageHeader}</span>
                </>
              ) : (
                <span>No photo column found — players will use the default placeholder.</span>
              )}
            </span>
            <span className="text-muted-foreground tabular-nums">
              Valid: <strong className="text-neon-green">{preview.summary.validImages}</strong>
              {" · "}Missing: <strong className="text-foreground/80">{preview.summary.missingImages}</strong>
              {" · "}Invalid:{" "}
              <strong className={preview.summary.invalidImages > 0 ? "text-destructive" : "text-foreground/80"}>
                {preview.summary.invalidImages}
              </strong>
              {Object.values(liveImageStatus).filter((s) => s === "error").length > 0 && (
                <>
                  {" · "}Unreachable:{" "}
                  <strong className="text-destructive">
                    {Object.values(liveImageStatus).filter((s) => s === "error").length}
                  </strong>
                </>
              )}
            </span>
          </div>

          {preview.summary.rows.some((r) => r.imageSourceType === "drive") && (
            <p className="text-[11px] text-muted-foreground">
              Google Drive links load only when sharing is set to <strong className="text-foreground">Anyone with the link → Viewer</strong>. Restricted or deleted files show as Invalid below and fall back to the default placeholder.
            </p>
          )}

          {/* Table */}
          <div className="overflow-x-auto border border-border/50 rounded-lg max-h-[380px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-card border-b border-border/60">
                <tr className="text-muted-foreground">
                  <th className="text-left p-2 font-display text-[10px]">Row</th>
                  <th className="text-left p-2 font-display text-[10px]">Photo</th>
                  <th className="text-left p-2 font-display text-[10px]">Status</th>
                  <th className="text-left p-2 font-display text-[10px]">Name</th>
                  <th className="text-left p-2 font-display text-[10px]">Group</th>
                  <th className="text-left p-2 font-display text-[10px]">Base</th>
                  <th className="text-left p-2 font-display text-[10px]">Image Status</th>
                  <th className="text-left p-2 font-display text-[10px]">Notes</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const live = liveImageStatus[row.rowNumber];
                  const imageState =
                    row.imageStatus === "invalid"
                      ? "invalid"
                      : row.imageStatus === "missing"
                        ? "missing"
                        : live === "error"
                          ? "unreachable"
                          : live === "loaded"
                            ? "loaded"
                            : "checking";

                  return (
                    <tr
                      key={row.rowNumber}
                      className={`border-b border-border/30 last:border-0 ${
                        row.status === "invalid"
                          ? "bg-destructive/10"
                          : row.status === "duplicate"
                            ? "bg-secondary/10"
                            : ""
                      }`}
                    >
                      <td className="p-2 tabular-nums text-muted-foreground">{row.rowNumber}</td>
                      <td className="p-2">
                        <PlayerPhoto
                          src={row.data?.image_url ?? (row.imageStatus === "valid" ? row.raw.image_url : null)}
                          name={row.raw.name || "?"}
                          size="xs"
                          onStatusChange={(st) => {
                            setLiveImageStatus((prev) =>
                              prev[row.rowNumber] === st ? prev : { ...prev, [row.rowNumber]: st }
                            );
                          }}
                        />
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {row.status === "valid" && (
                          <span className="inline-flex items-center gap-1 text-neon-green font-medium">
                            <CheckCircle2 className="w-3 h-3" /> Valid
                          </span>
                        )}
                        {row.status === "duplicate" && (
                          <span className="inline-flex items-center gap-1 text-secondary font-medium">
                            <Copy className="w-3 h-3" /> Duplicate
                          </span>
                        )}
                        {row.status === "invalid" && (
                          <span className="inline-flex items-center gap-1 text-destructive font-medium">
                            <AlertTriangle className="w-3 h-3" /> Invalid
                          </span>
                        )}
                      </td>
                      <td className="p-2 font-medium text-foreground whitespace-nowrap">
                        {row.raw.name || <span className="text-destructive italic">Missing</span>}
                      </td>
                      <td className="p-2 text-muted-foreground whitespace-nowrap">
                        {getGenderLabel(preview.gender)}
                      </td>
                      <td className="p-2 tabular-nums whitespace-nowrap">
                        {row.data ? formatCurrency(row.data.base_price) : (row.raw.base_price || <span className="text-destructive italic">Missing</span>)}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {imageState === "missing" && (
                          <span className="text-muted-foreground italic">Missing</span>
                        )}
                        {imageState === "checking" && (
                          <span className="text-muted-foreground">
                            {row.imageSourceType === "drive" ? "Drive (checking…)" : "Checking…"}
                          </span>
                        )}
                        {imageState === "loaded" && (
                          <span className="text-neon-green font-medium">
                            Valid{row.imageSourceType === "drive" ? " (Drive)" : ""}
                          </span>
                        )}
                        {(imageState === "invalid" || imageState === "unreachable") && (
                          <span className="text-destructive font-medium">Invalid</span>
                        )}
                      </td>
                      <td className="p-2 text-destructive/90 max-w-[260px]">
                        {[
                          ...row.errors,
                          ...row.warnings,
                          imageState === "unreachable" ? DRIVE_ACCESS_ERROR_HINT : "",
                        ]
                          .filter(Boolean)
                          .join("; ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalMatching > 200 && (
            <p className="text-[11px] text-muted-foreground">
              Showing first 200 of {totalMatching} rows. All {preview.summary.valid} valid rows will be imported on confirmation.
            </p>
          )}

          {/* Confirm import */}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
            <p className="text-xs text-muted-foreground">
              {preview.summary.valid} valid row(s) ready to import into{" "}
              <span className="text-foreground font-medium">
                {preview.gender === "boys" ? "Boys" : "Girls"} • General Slot
              </span>
              . Duplicates and invalid rows will be skipped.
            </p>
            <Button
              variant="neon"
              onClick={() => void confirmImport()}
              disabled={importing || preview.summary.valid === 0 || preview.summary.missingHeaders.length > 0}
            >
              {importing ? `Importing (${progress}%)...` : `Confirm Import (${preview.summary.valid})`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

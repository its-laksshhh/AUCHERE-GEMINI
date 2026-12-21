import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChevronDown, ChevronUp, AlertCircle } from "lucide-react";
import type { Player, Slot } from "@/lib/auctionCalc";
import type { PlayerGender } from "@/lib/csvPlayers";

export interface PlayerFormValues {
  name: string;
  gender: PlayerGender;
  base_price: number;
  slot_id: string | null;
  slot: number;
  category: string | null;
  batting_hand: string | null;
  player_role: string | null;
  bowling_type: string | null;
  bowling_arm: string | null;
  is_wicketkeeper: boolean | null;
  image_url: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  player?: Player | null;
  defaultGender?: PlayerGender;
  defaultSlotId?: string | null;
  slots: Slot[];
  /** Should throw an Error (or return an error message string) if saving fails so the dialog stays open. */
  onSubmit: (values: PlayerFormValues, editingPlayerId?: string) => Promise<void>;
}

const ROLE_OPTIONS = [
  { value: "", label: "Not specified" },
  { value: "Batsman", label: "Batsman" },
  { value: "Bowler", label: "Bowler" },
  { value: "All-Rounder", label: "All-Rounder" },
  { value: "Wicket-Keeper", label: "Wicket-Keeper" },
] as const;

function mapCategoryToDbRole(category: string): {
  player_role: string | null;
  is_wicketkeeper: boolean | null;
} {
  switch (category) {
    case "Batsman":
      return { player_role: "Batsman", is_wicketkeeper: null };
    case "Bowler":
      return { player_role: "Bowler", is_wicketkeeper: null };
    case "All-Rounder":
      return { player_role: "All-rounder", is_wicketkeeper: null };
    case "Wicket-Keeper":
      return { player_role: "Wicketkeeper", is_wicketkeeper: true };
    default:
      return { player_role: null, is_wicketkeeper: null };
  }
}

function normalizeExistingCategory(player: Player): string {
  const raw = (player.category || player.player_role || "").trim().toLowerCase();
  if (raw.includes("wicket") || raw === "wk") return "Wicket-Keeper";
  if (raw.includes("all")) return "All-Rounder";
  if (raw.includes("bowl")) return "Bowler";
  if (raw.includes("bat")) return "Batsman";
  return "";
}

export default function PlayerFormDialog({
  open,
  onOpenChange,
  player,
  defaultGender = "boys",
  defaultSlotId = null,
  slots,
  onSubmit,
}: Props) {
  const [name, setName] = useState("");
  const [gender, setGender] = useState<PlayerGender>(defaultGender);
  const [basePrice, setBasePrice] = useState("200");
  const [slotId, setSlotId] = useState<string>("");
  const [role, setRole] = useState("");
  const [battingHand, setBattingHand] = useState("");
  const [bowlingType, setBowlingType] = useState("");
  const [bowlingArm, setBowlingArm] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (player) {
      setName(player.name);
      setGender(player.gender === "girls" ? "girls" : "boys");
      setBasePrice(String(player.base_price));
      setSlotId(player.slot_id ?? "");
      setRole(normalizeExistingCategory(player));
      setBattingHand(player.batting_hand ?? "");
      setBowlingType(player.bowling_type ?? "");
      setBowlingArm(player.bowling_arm ?? "");
      setImageUrl(player.image_url ?? "");
      setShowMore(Boolean(player.batting_hand || player.bowling_type || player.bowling_arm || player.image_url));
    } else {
      setName("");
      setGender(defaultGender);
      setBasePrice("200");
      setSlotId(defaultSlotId ?? "");
      setRole("");
      setBattingHand("");
      setBowlingType("");
      setBowlingArm("");
      setImageUrl("");
      setShowMore(false);
    }
  }, [open, player, defaultGender, defaultSlotId]);

  const submitWithMode = async (addAnother: boolean) => {
    setFormError(null);
    const trimmedName = name.trim();
    const cleanedPrice = basePrice.trim();

    if (!trimmedName) {
      setFormError("Please enter the player name.");
      return;
    }
    if (!/^\d+$/.test(cleanedPrice)) {
      setFormError("Base price must be a whole number (e.g. 200).");
      return;
    }
    const parsedPrice = Number(cleanedPrice);
    if (!Number.isSafeInteger(parsedPrice) || parsedPrice <= 0) {
      setFormError("Base price must be greater than 0.");
      return;
    }

    const trimmedUrl = imageUrl.trim();
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      setFormError("Photo URL must start with http:// or https://");
      return;
    }

    const chosenSlot = slotId ? slots.find((s) => s.id === slotId) : undefined;
    const roleMapped = mapCategoryToDbRole(role);

    setSaving(true);
    try {
      await onSubmit(
        {
          name: trimmedName,
          gender,
          base_price: parsedPrice,
          slot_id: chosenSlot ? chosenSlot.id : null,
          slot: chosenSlot ? chosenSlot.sort_order : 0,
          category: role || null,
          player_role: roleMapped.player_role,
          batting_hand: battingHand || null,
          bowling_type: bowlingType || null,
          bowling_arm: bowlingArm || null,
          is_wicketkeeper:
            role === "Wicket-Keeper"
              ? true
              : player && !role
                ? player.is_wicketkeeper
                : roleMapped.is_wicketkeeper,
          image_url: trimmedUrl || null,
        },
        player?.id
      );

      if (addAnother && !player) {
        setName("");
        setRole("");
        setBattingHand("");
        setBowlingType("");
        setBowlingArm("");
        setImageUrl("");
        setShowMore(false);
        setFormError(null);
      } else {
        onOpenChange(false);
      }
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : "Could not save player. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitWithMode(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-md rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto">
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="font-display text-base text-foreground tracking-wide">
            {player ? "Edit Player" : "Add Player"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Enter only the basics. Optional details stay blank unless you choose them.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 pt-1">
          {formError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Player Name */}
          <div className="space-y-1.5">
            <Label htmlFor="player-name" className="text-xs font-medium text-foreground/90">
              Player Name
            </Label>
            <Input
              id="player-name"
              value={name}
              onChange={(e) => { setName(e.target.value); if (formError) setFormError(null); }}
              placeholder="e.g. Virat Kohli"
              autoFocus
              className="bg-muted border-border h-11 text-sm"
            />
          </div>

          {/* Group toggle + Base Price */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground/90">Group</Label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted border border-border h-11">
                <button
                  type="button"
                  onClick={() => setGender("boys")}
                  className={`rounded-md text-sm font-medium transition-colors ${
                    gender === "boys"
                      ? "bg-card text-foreground shadow-sm border border-primary/30"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Boys
                </button>
                <button
                  type="button"
                  onClick={() => setGender("girls")}
                  className={`rounded-md text-sm font-medium transition-colors ${
                    gender === "girls"
                      ? "bg-card text-foreground shadow-sm border border-primary/30"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Girls
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="player-price" className="text-xs font-medium text-foreground/90">
                Base Price (₹L)
              </Label>
              <Input
                id="player-price"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={basePrice}
                onChange={(e) => { setBasePrice(e.target.value); if (formError) setFormError(null); }}
                placeholder="200"
                className="bg-muted border-border h-11 text-sm font-medium tabular-nums"
              />
            </div>
          </div>

          {/* Role + Slot */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="player-role" className="text-xs font-medium text-foreground/90">
                Role
              </Label>
              <select
                id="player-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full h-11 px-3 rounded-md bg-muted border border-border text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="player-slot" className="text-xs font-medium text-foreground/90">
                Slot
              </Label>
              <select
                id="player-slot"
                value={slotId}
                onChange={(e) => setSlotId(e.target.value)}
                className="w-full h-11 px-3 rounded-md bg-muted border border-border text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">General (Unassigned)</option>
                {slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Progressive disclosure for optional details */}
          <div className="border-t border-border/60 pt-3">
            <button
              type="button"
              onClick={() => setShowMore((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground py-1.5 transition-colors"
            >
              <span>More details (optional)</span>
              {showMore ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showMore && (
              <div className="space-y-3 pt-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="player-bat" className="text-xs text-muted-foreground">
                      Batting Hand
                    </Label>
                    <select
                      id="player-bat"
                      value={battingHand}
                      onChange={(e) => setBattingHand(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-md bg-muted border border-border text-sm text-foreground"
                    >
                      <option value="">Not specified</option>
                      <option value="Right">Right</option>
                      <option value="Left">Left</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="player-bowl" className="text-xs text-muted-foreground">
                      Bowling Type
                    </Label>
                    <select
                      id="player-bowl"
                      value={bowlingType}
                      onChange={(e) => setBowlingType(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-md bg-muted border border-border text-sm text-foreground"
                    >
                      <option value="">Not specified</option>
                      <option value="Fast">Fast</option>
                      <option value="Medium">Medium</option>
                      <option value="Spin">Spin</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="player-arm" className="text-xs text-muted-foreground">
                      Bowling Arm
                    </Label>
                    <select
                      id="player-arm"
                      value={bowlingArm}
                      onChange={(e) => setBowlingArm(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-md bg-muted border border-border text-sm text-foreground"
                    >
                      <option value="">Not specified</option>
                      <option value="Right">Right</option>
                      <option value="Left">Left</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="player-img" className="text-xs text-muted-foreground">
                    Photo URL
                  </Label>
                  <Input
                    id="player-img"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://example.com/photo.jpg"
                    className="bg-muted border-border h-10 text-sm"
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="flex-col-reverse sm:flex-row gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              className="h-11 sm:h-9 w-full sm:w-auto"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            {!player && (
              <Button
                type="button"
                variant="outline"
                className="h-11 sm:h-9 w-full sm:w-auto whitespace-nowrap"
                onClick={() => void submitWithMode(true)}
                disabled={saving}
              >
                Save & Add Another
              </Button>
            )}
            <Button
              type="submit"
              variant="neon"
              className="h-11 sm:h-9 w-full sm:w-auto whitespace-nowrap"
              disabled={saving}
            >
              {saving ? "Saving..." : player ? "Save Changes" : "Add Player"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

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
import { computeTeamStats, formatCurrency, type Player, type Team } from "@/lib/auctionCalc";

interface Props {
  player: Player | null;
  teams: Team[];
  allPlayers: Player[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (playerId: string, newTeamId: string, newAmount: number) => Promise<void>;
}

export default function EditSoldPlayerDialog({
  player,
  teams,
  allPlayers,
  open,
  onOpenChange,
  onConfirm,
}: Props) {
  const [teamId, setTeamId] = useState("");
  const [amount, setAmount] = useState("");
  const [confirmStep, setConfirmStep] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (player && open) {
      setTeamId(player.sold_to_team_id ?? "");
      setAmount(String(player.sold_price ?? ""));
      setConfirmStep(false);
    }
  }, [player, open]);

  if (!player) return null;

  const parsedAmount = parseInt(amount, 10);
  const isValidAmount = /^\d+$/.test(amount.trim()) && parsedAmount >= 0;
  const oldTeam = teams.find((t) => t.id === player.sold_to_team_id);
  const newTeam = teams.find((t) => t.id === teamId);

  const otherPlayers = allPlayers.filter((p) => p.id !== player.id);
  const newTeamBaseStats = newTeam ? computeTeamStats(newTeam, otherPlayers) : null;
  const maxAllowed = newTeamBaseStats ? newTeamBaseStats.remainingBudget : 0;
  const exceedsBudget = isValidAmount && newTeamBaseStats ? parsedAmount > maxAllowed : false;
  const hasChanged = teamId !== player.sold_to_team_id || parsedAmount !== player.sold_price;

  const oldTeamAfter =
    oldTeam && oldTeam.id !== teamId
      ? computeTeamStats(oldTeam, otherPlayers).remainingBudget
      : null;
  const newTeamAfter = newTeamBaseStats && isValidAmount ? newTeamBaseStats.remainingBudget - parsedAmount : null;

  const handleSave = async () => {
    if (!isValidAmount || !teamId || exceedsBudget || !hasChanged) return;
    setSaving(true);
    try {
      await onConfirm(player.id, teamId, parsedAmount);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-md rounded-2xl p-5 sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-base text-secondary tracking-wide">
            Edit Sold Player
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Update team assignment and/or bid price for{" "}
            <span className="text-foreground font-medium">{player.name}</span>. All affected team budgets are recalculated atomically in the database and logged for audit.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-lg bg-muted/50 p-3 text-xs flex items-center justify-between">
            <span className="text-muted-foreground">Current Record</span>
            <span className="font-medium text-foreground">
              {oldTeam?.name ?? "Unknown"} • {formatCurrency(player.sold_price)}
            </span>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-foreground/80">Assigned Team</Label>
            <select
              value={teamId}
              onChange={(e) => { setTeamId(e.target.value); setConfirmStep(false); }}
              className="w-full h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm text-foreground"
            >
              {teams.map((t) => {
                const avail = computeTeamStats(t, otherPlayers).remainingBudget;
                return (
                  <option key={t.id} value={t.id}>
                    {t.logo_emoji} {t.name} (Available: {formatCurrency(avail)})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-foreground/80">Final Bid Price (₹L)</Label>
            <Input
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setConfirmStep(false); }}
              className="bg-muted border-border h-11 sm:h-9 font-display tabular-nums"
            />
            {exceedsBudget && (
              <p className="text-[11px] text-destructive">
                Exceeds {newTeam?.name}&apos;s available budget ({formatCurrency(maxAllowed)}).
              </p>
            )}
          </div>

          {newTeam && isValidAmount && !exceedsBudget && hasChanged && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-1">
              <p className="font-display text-[10px] text-primary tracking-wider">UPDATED BALANCE PREVIEW</p>
              {oldTeamAfter !== null && oldTeam && (
                <p className="text-muted-foreground">
                  {oldTeam.name}: remaining purse becomes{" "}
                  <span className="text-neon-green font-semibold tabular-nums">{formatCurrency(oldTeamAfter)}</span>
                </p>
              )}
              <p className="text-muted-foreground">
                {newTeam.name}: remaining purse becomes{" "}
                <span className="text-secondary font-semibold tabular-nums">{formatCurrency(newTeamAfter)}</span>
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
          <Button variant="ghost" className="h-11 sm:h-9 w-full sm:w-auto" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          {!confirmStep ? (
            <Button
              variant="neon"
              className="h-11 sm:h-9 w-full sm:w-auto"
              disabled={!isValidAmount || !teamId || exceedsBudget || !hasChanged}
              onClick={() => setConfirmStep(true)}
            >
              Review & Confirm
            </Button>
          ) : (
            <Button
              variant="secondary"
              className="h-11 sm:h-9 w-full sm:w-auto"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? "Saving..." : "Confirm Change"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

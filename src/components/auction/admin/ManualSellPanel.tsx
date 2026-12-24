import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Gavel, UserX } from "lucide-react";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import {
  computeTeamStats,
  formatCurrency,
  getGenderLabel,
  getPlayerTags,
  getSlotLabel,
  type Player,
  type Slot,
  type Team,
} from "@/lib/auctionCalc";

interface Props {
  activePlayer: Player;
  teams: Team[];
  allPlayers: Player[];
  slots: Slot[];
  busy: boolean;
  onSell: (playerId: string, teamId: string, amount: number) => Promise<void>;
  onMarkUnsold: (player: Player) => Promise<void>;
}

export default function ManualSellPanel({
  activePlayer,
  teams,
  allPlayers,
  slots,
  busy,
  onSell,
  onMarkUnsold,
}: Props) {
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [bidAmount, setBidAmount] = useState(String(activePlayer.base_price));
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setBidAmount(String(activePlayer.base_price));
    setSelectedTeamId((prev) => (teams.some((t) => t.id === prev) ? prev : teams[0]?.id ?? ""));
    setConfirmOpen(false);
  }, [activePlayer.id, activePlayer.base_price, teams]);

  const parsedAmount = parseInt(bidAmount, 10);
  const isValidAmount = /^\d+$/.test(bidAmount.trim()) && parsedAmount >= 0;
  const selectedTeam = teams.find((t) => t.id === selectedTeamId);
  const selectedStats = selectedTeam ? computeTeamStats(selectedTeam, allPlayers) : null;
  const exceedsBudget = Boolean(selectedStats && isValidAmount && parsedAmount > selectedStats.remainingBudget);
  const canSell = Boolean(selectedTeam && isValidAmount && !exceedsBudget && !busy);
  const tags = getPlayerTags(activePlayer);

  const handleConfirmSell = async () => {
    if (!canSell || !selectedTeam) return;
    await onSell(activePlayer.id, selectedTeam.id, parsedAmount);
    setConfirmOpen(false);
  };

  return (
    <div className="scoreboard-border rounded-2xl p-4 sm:p-5 glow-green space-y-4">
      <div className="flex items-center gap-3.5 sm:gap-4">
        <PlayerPhoto key={activePlayer.id} src={activePlayer.image_url} name={activePlayer.name} size="lg" priority />
        <div className="space-y-1 min-w-0">
          <p className="text-xs text-primary font-medium">
            Now bidding · {getGenderLabel(activePlayer.gender)} · {getSlotLabel(activePlayer, slots)}
          </p>
          <h2 className="text-xl sm:text-2xl font-display font-bold text-foreground leading-tight truncate">
            {activePlayer.name}
          </h2>
          <p className="text-xs text-muted-foreground">
            {activePlayer.category || "No role"} · Base{" "}
            <span className="tabular-nums text-foreground/85">{formatCurrency(activePlayer.base_price)}</span>
            {tags.length > 0 ? ` · ${tags.join(" · ")}` : ""}
          </p>
        </div>
      </div>

      {/* Manual custom bid & team selection */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
        <div className="space-y-1.5">
          <Label htmlFor="manual-bid-input" className="text-xs text-foreground/85">
            Final Bid (₹L)
          </Label>
          <Input
            id="manual-bid-input"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={bidAmount}
            onChange={(e) => setBidAmount(e.target.value)}
            placeholder="Enter bid amount"
            className="bg-muted border-border h-11 text-base font-medium tabular-nums"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="manual-team-select" className="text-xs text-foreground/85">
            Purchasing Team
          </Label>
          <select
            id="manual-team-select"
            value={selectedTeamId}
            onChange={(e) => setSelectedTeamId(e.target.value)}
            className="w-full h-11 px-3 rounded-md bg-muted border border-border text-sm text-foreground"
          >
            {teams.length === 0 && <option value="">No teams joined yet</option>}
            {teams.map((t) => {
              const st = computeTeamStats(t, allPlayers);
              return (
                <option key={t.id} value={t.id}>
                  {t.logo_emoji} {t.name} ({formatCurrency(st.remainingBudget)})
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex items-end gap-2">
          <Button
            variant="neon"
            className="flex-1 h-11 text-sm font-medium whitespace-nowrap"
            disabled={!canSell}
            onClick={() => setConfirmOpen(true)}
          >
            <Gavel className="w-4 h-4 mr-1.5" /> Sell Player
          </Button>
          <Button
            variant="destructive"
            className="h-11 px-4 text-sm whitespace-nowrap shrink-0"
            disabled={busy}
            onClick={() => void onMarkUnsold(activePlayer)}
          >
            <UserX className="w-4 h-4 mr-1" /> Unsold
          </Button>
        </div>
      </div>

      {exceedsBudget && selectedTeam && selectedStats && (
        <p className="text-xs text-destructive">
          Exceeds {selectedTeam.name}&apos;s remaining purse ({formatCurrency(selectedStats.remainingBudget)}).
        </p>
      )}
      {selectedTeam && selectedStats && isValidAmount && !exceedsBudget && (
        <p className="text-xs text-muted-foreground">
          {selectedTeam.name} purse after sale:{" "}
          <span className="text-neon-green font-semibold tabular-nums">
            {formatCurrency(selectedStats.remainingBudget - parsedAmount)}
          </span>
        </p>
      )}

      {/* Confirmation dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-md rounded-2xl">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-base text-primary tracking-wide">
              Confirm Sale
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This sale saves immediately and updates all live participant screens.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl bg-muted/50 p-4 space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Player</span>
              <span className="font-semibold text-foreground text-right">{activePlayer.name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Team</span>
              <span className="font-semibold text-neon-green text-right">
                {selectedTeam?.logo_emoji} {selectedTeam?.name}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Final Bid</span>
              <span className="font-display font-bold text-secondary tabular-nums">
                {formatCurrency(parsedAmount)}
              </span>
            </div>
            {selectedStats && (
              <div className="flex justify-between gap-2 border-t border-border/50 pt-2 text-xs">
                <span className="text-muted-foreground">Purse after sale</span>
                <span className="font-medium tabular-nums text-foreground">
                  {formatCurrency(selectedStats.remainingBudget - parsedAmount)}
                </span>
              </div>
            )}
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button variant="ghost" className="h-11 sm:h-9 w-full sm:w-auto" onClick={() => setConfirmOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="neon" className="h-11 sm:h-9 w-full sm:w-auto" onClick={() => void handleConfirmSell()} disabled={busy}>
              {busy ? "Selling..." : "Confirm Sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

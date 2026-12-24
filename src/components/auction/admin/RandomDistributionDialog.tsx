import { useState, useMemo, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Shuffle } from "lucide-react";
import {
  buildRandomAllocation,
  getDistributablePlayers,
  getGenderLabel,
  getSlotLabel,
  type DistributionSource,
  type Player,
  type RandomAllocationProposal,
  type Slot,
  type Team,
} from "@/lib/auctionCalc";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultSource: DistributionSource;
  players: Player[];
  slots: Slot[];
  teams: Team[];
  onConfirm: (allocations: Array<{ player_id: string; team_id: string }>) => Promise<void>;
}

export default function RandomDistributionDialog({
  open,
  onOpenChange,
  defaultSource,
  players,
  slots,
  teams,
  onConfirm,
}: Props) {
  const [source, setSource] = useState<DistributionSource>(defaultSource);
  const [teamCountInput, setTeamCountInput] = useState(String(Math.max(1, teams.length)));
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<string>>(new Set());
  const [genderScope, setGenderScope] = useState<"all" | "boys" | "girls">("all");
  const [proposals, setProposals] = useState<RandomAllocationProposal[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSource(defaultSource);
    setGenderScope("all");
    setTeamCountInput(String(teams.length));
    setSelectedTeamIds(new Set(teams.map((t) => t.id)));
    setProposals(null);
  }, [open, defaultSource, teams]);

  const unsoldCount = useMemo(() => getDistributablePlayers(players, "unsold").length, [players]);
  const generalCount = useMemo(() => getDistributablePlayers(players, "general").length, [players]);
  const bothCount = useMemo(() => getDistributablePlayers(players, "both").length, [players]);

  const sourceAllPlayers = useMemo(
    () => getDistributablePlayers(players, source, "all"),
    [players, source]
  );

  const eligibleForDistribution = useMemo(
    () => getDistributablePlayers(players, source, genderScope),
    [players, source, genderScope]
  );

  const toggleTeam = (teamId: string) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      setTeamCountInput(String(next.size));
      return next;
    });
    setProposals(null);
  };

  const applyTeamCount = (countStr: string) => {
    setTeamCountInput(countStr);
    const n = parseInt(countStr, 10);
    if (!Number.isFinite(n) || n < 0) return;
    const clamped = Math.min(n, teams.length);
    setSelectedTeamIds(new Set(teams.slice(0, clamped).map((t) => t.id)));
    setProposals(null);
  };

  const handleGeneratePreview = () => {
    const selectedTeams = teams.filter((t) => selectedTeamIds.has(t.id));
    if (selectedTeams.length === 0 || eligibleForDistribution.length === 0) return;
    setProposals(buildRandomAllocation(eligibleForDistribution, selectedTeams));
  };

  const handleConfirmDistribution = async () => {
    if (!proposals || proposals.length === 0) return;
    setSaving(true);
    try {
      await onConfirm(
        proposals.map((item) => ({ player_id: item.player.id, team_id: item.team.id }))
      );
      onOpenChange(false);
      setProposals(null);
    } finally {
      setSaving(false);
    }
  };

  const groupedPreview = useMemo(() => {
    if (!proposals) return [];
    const map = new Map<string, { team: Team; players: Player[] }>();
    for (const { player, team } of proposals) {
      const entry = map.get(team.id) ?? { team, players: [] };
      entry.players.push(player);
      map.set(team.id, entry);
    }
    return Array.from(map.values());
  }, [proposals]);

  const titleLabel =
    source === "general"
      ? "Randomly Distribute General Slot Players"
      : source === "both"
        ? "Randomly Distribute Players"
        : "Randomly Distribute Unsold Players";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl max-h-[90dvh] overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-base text-secondary tracking-wide">
            {titleLabel}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Evenly assigns unassigned players across selected teams without affecting budgets or bid prices.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs text-foreground/85">Player Source</Label>
              <select
                value={source}
                onChange={(e) => {
                  setSource(e.target.value as DistributionSource);
                  setProposals(null);
                }}
                className="w-full h-10 px-3 rounded-md bg-muted border border-border text-sm text-foreground"
              >
                <option value="unsold">Unsold only ({unsoldCount})</option>
                <option value="general">General Slot only ({generalCount})</option>
                <option value="both">Unsold + General ({bothCount})</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-foreground/85">Participating Teams</Label>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.max(1, teams.length)}
                value={teamCountInput}
                onChange={(e) => applyTeamCount(e.target.value)}
                className="bg-muted border-border h-10 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-foreground/85">Player Group</Label>
              <select
                value={genderScope}
                onChange={(e) => {
                  setGenderScope(e.target.value as typeof genderScope);
                  setProposals(null);
                }}
                className="w-full h-10 px-3 rounded-md bg-muted border border-border text-sm text-foreground"
              >
                <option value="all">All ({sourceAllPlayers.length})</option>
                <option value="boys">
                  Boys only ({sourceAllPlayers.filter((p) => p.gender === "boys").length})
                </option>
                <option value="girls">
                  Girls only ({sourceAllPlayers.filter((p) => p.gender === "girls").length})
                </option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-foreground/85">
              Select Teams ({selectedTeamIds.size} of {teams.length})
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {teams.map((t) => {
                const checked = selectedTeamIds.has(t.id);
                return (
                  <label
                    key={t.id}
                    className={`flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                      checked ? "border-primary/40 bg-primary/10" : "border-border/50 bg-muted/30"
                    }`}
                  >
                    <Checkbox checked={checked} onCheckedChange={() => toggleTeam(t.id)} />
                    <span className="text-base">{t.logo_emoji}</span>
                    <span className="text-sm font-medium text-foreground truncate">{t.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <p className="text-xs text-muted-foreground">
              Eligible players: <strong className="text-foreground tabular-nums">{eligibleForDistribution.length}</strong>
            </p>
            <Button
              variant="outline"
              className="h-10 sm:h-9 text-xs"
              onClick={handleGeneratePreview}
              disabled={selectedTeamIds.size === 0 || eligibleForDistribution.length === 0}
            >
              <Shuffle className="w-3.5 h-3.5 mr-1.5" />
              {proposals ? "Re-shuffle Preview" : "Preview Distribution"}
            </Button>
          </div>

          {groupedPreview.length > 0 && (
            <div className="space-y-3 border-t border-border/60 pt-4">
              <p className="text-xs font-medium text-primary">
                Proposed allocation ({proposals?.length ?? 0} players)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[240px] overflow-y-auto pr-1">
                {groupedPreview.map(({ team, players: assigned }) => (
                  <div key={team.id} className="rounded-xl border border-border/60 bg-muted/30 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {team.logo_emoji} {team.name}
                      </span>
                      <span className="text-xs text-accent font-medium tabular-nums">+{assigned.length}</span>
                    </div>
                    <ul className="space-y-0.5 text-xs text-muted-foreground">
                      {assigned.map((p) => (
                        <li key={p.id} className="truncate">
                          {p.name} · {getGenderLabel(p.gender)} · {getSlotLabel(p, slots)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
          <Button
            variant="ghost"
            className="h-11 sm:h-9 w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            variant="neon"
            className="h-11 sm:h-9 w-full sm:w-auto"
            disabled={!proposals || proposals.length === 0 || saving}
            onClick={() => void handleConfirmDistribution()}
          >
            {saving ? "Saving..." : `Confirm (${proposals?.length ?? 0})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

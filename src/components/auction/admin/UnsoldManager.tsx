import { useState, useMemo } from "react";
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
import { Shuffle, RotateCcw, Undo2 } from "lucide-react";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import {
  buildRandomAllocation,
  formatCurrency,
  getGenderLabel,
  getPlayerTags,
  getSlotLabel,
  isMarkedUnsold,
  type Player,
  type RandomAllocationProposal,
  type Slot,
  type Team,
} from "@/lib/auctionCalc";

interface Props {
  players: Player[];
  slots: Slot[];
  teams: Team[];
  busy: boolean;
  onReturnToPool: (player: Player) => Promise<void>;
  onConfirmRandomAllocation: (allocations: Array<{ player_id: string; team_id: string }>) => Promise<void>;
  onUndoAllocation: (player: Player) => Promise<void>;
  onReassignAllocation: (player: Player, newTeamId: string) => Promise<void>;
}

export default function UnsoldManager({
  players,
  slots,
  teams,
  busy,
  onReturnToPool,
  onConfirmRandomAllocation,
  onUndoAllocation,
  onReassignAllocation,
}: Props) {
  const [distOpen, setDistOpen] = useState(false);
  const [teamCountInput, setTeamCountInput] = useState(String(Math.max(1, teams.length)));
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<string>>(new Set());
  const [genderScope, setGenderScope] = useState<"all" | "boys" | "girls">("all");
  const [proposals, setProposals] = useState<RandomAllocationProposal[] | null>(null);
  const [saving, setSaving] = useState(false);

  const unsoldPlayers = useMemo(() => players.filter((p) => isMarkedUnsold(p)), [players]);
  const allocatedPlayers = useMemo(() => players.filter((p) => p.status === "allocated"), [players]);

  const eligibleForDistribution = useMemo(
    () =>
      unsoldPlayers.filter(
        (p) =>
          !p.sold_to_team_id &&
          !p.allocated_to_team_id &&
          (genderScope === "all" || p.gender === genderScope)
      ),
    [unsoldPlayers, genderScope]
  );

  const openDistribution = () => {
    setProposals(null);
    setGenderScope("all");
    setTeamCountInput(String(teams.length));
    setSelectedTeamIds(new Set(teams.map((t) => t.id)));
    setDistOpen(true);
  };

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
      await onConfirmRandomAllocation(
        proposals.map((item) => ({ player_id: item.player.id, team_id: item.team.id }))
      );
      setDistOpen(false);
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

  return (
    <div className="space-y-4">
      {/* Unsold Players */}
      <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base text-foreground tracking-wide">
              Unsold Players <span className="text-muted-foreground tabular-nums">({unsoldPlayers.length})</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Return players to the auction pool or distribute them evenly across selected teams.
            </p>
          </div>
          <Button
            variant="secondary"
            className="h-11 sm:h-9 w-full sm:w-auto text-sm sm:text-xs whitespace-nowrap shrink-0"
            disabled={unsoldPlayers.length === 0 || teams.length === 0 || busy}
            onClick={openDistribution}
          >
            <Shuffle className="w-4 h-4 mr-1.5" /> Distribute Randomly
          </Button>
        </div>

        {unsoldPlayers.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground border border-dashed border-border/60 rounded-xl">
            No players are currently marked unsold.
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="md:hidden space-y-2.5">
              {unsoldPlayers.map((p) => (
                <div key={p.id} className="rounded-xl border border-border/60 bg-muted/20 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerPhoto src={p.image_url} name={p.name} size="xs" />
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-foreground truncate">{p.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {getGenderLabel(p.gender)} · {getSlotLabel(p, slots)} ·{" "}
                          <span className="tabular-nums">{formatCurrency(p.base_price)}</span>
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-destructive font-medium shrink-0">Unsold</span>
                  </div>
                  <Button
                    variant="outline"
                    className="w-full h-10 text-xs"
                    disabled={busy}
                    onClick={() => void onReturnToPool(p)}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Return to Pool
                  </Button>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto border border-border/50 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/60 text-muted-foreground bg-muted/20">
                    <th className="text-left p-3 font-medium">Player</th>
                    <th className="text-left p-3 font-medium">Details</th>
                    <th className="text-left p-3 font-medium">Slot</th>
                    <th className="text-right p-3 font-medium">Base</th>
                    <th className="text-right p-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {unsoldPlayers.map((p) => {
                    const tags = getPlayerTags(p);
                    return (
                      <tr key={p.id} className="border-b border-border/30 last:border-0 hover:bg-muted/20">
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <PlayerPhoto src={p.image_url} name={p.name} size="xs" />
                            <div>
                              <p className="font-medium text-foreground">{p.name}</p>
                              <p className="text-[11px] text-muted-foreground">{getGenderLabel(p.gender)}</p>
                            </div>
                          </div>
                        </td>
                        <td className="p-3 text-muted-foreground">
                          {[p.category, ...tags].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="p-3 text-foreground/80">{getSlotLabel(p, slots)}</td>
                        <td className="p-3 text-right tabular-nums">{formatCurrency(p.base_price)}</td>
                        <td className="p-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            disabled={busy}
                            onClick={() => void onReturnToPool(p)}
                          >
                            <RotateCcw className="w-3 h-3 mr-1" /> Return to Pool
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Randomly Allocated Players */}
      {allocatedPlayers.length > 0 && (
        <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="font-display text-sm text-accent tracking-wide">
              Randomly Allocated <span className="text-muted-foreground tabular-nums">({allocatedPlayers.length})</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Kept separate from sales — no bid price and no budget deducted.
            </p>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-2.5">
            {allocatedPlayers.map((p) => (
              <div key={p.id} className="rounded-xl border border-accent/25 bg-accent/5 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <PlayerPhoto src={p.image_url} name={p.name} size="xs" />
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-foreground truncate">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {getGenderLabel(p.gender)} · {getSlotLabel(p, slots)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={p.allocated_to_team_id ?? ""}
                    onChange={(e) => e.target.value && void onReassignAllocation(p, e.target.value)}
                    disabled={busy}
                    className="flex-1 h-10 px-3 rounded-lg bg-muted border border-border text-sm text-foreground"
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.logo_emoji} {t.name}</option>
                    ))}
                  </select>
                  <Button
                    variant="outline"
                    className="h-10 px-3 text-xs text-muted-foreground shrink-0"
                    disabled={busy}
                    onClick={() => void onUndoAllocation(p)}
                  >
                    <Undo2 className="w-3.5 h-3.5 mr-1" /> Undo
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto border border-border/50 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border/60 text-muted-foreground bg-muted/20">
                  <th className="text-left p-2.5 font-medium">Player</th>
                  <th className="text-left p-2.5 font-medium">Group</th>
                  <th className="text-left p-2.5 font-medium">Slot</th>
                  <th className="text-left p-2.5 font-medium">Assigned Team</th>
                  <th className="text-right p-2.5 font-medium">Undo</th>
                </tr>
              </thead>
              <tbody>
                {allocatedPlayers.map((p) => (
                  <tr key={p.id} className="border-b border-border/30 last:border-0">
                    <td className="p-2.5">
                      <div className="flex items-center gap-2.5">
                        <PlayerPhoto src={p.image_url} name={p.name} size="xs" />
                        <span className="font-medium text-foreground">{p.name}</span>
                      </div>
                    </td>
                    <td className="p-2.5 text-muted-foreground">{getGenderLabel(p.gender)}</td>
                    <td className="p-2.5 text-muted-foreground">{getSlotLabel(p, slots)}</td>
                    <td className="p-2.5">
                      <select
                        value={p.allocated_to_team_id ?? ""}
                        onChange={(e) => e.target.value && void onReassignAllocation(p, e.target.value)}
                        disabled={busy}
                        className="h-8 px-2 rounded bg-muted border border-border text-xs text-foreground"
                      >
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>{t.logo_emoji} {t.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs text-muted-foreground hover:text-destructive"
                        disabled={busy}
                        onClick={() => void onUndoAllocation(p)}
                      >
                        <Undo2 className="w-3 h-3 mr-1" /> Undo
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Random Distribution Dialog */}
      <Dialog open={distOpen} onOpenChange={setDistOpen}>
        <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl max-h-[90dvh] overflow-y-auto p-5 sm:p-6">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-base text-secondary tracking-wide">
              Randomly Distribute Unsold Players
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Evenly assigns unsold players across selected teams without affecting budgets or bid prices.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  onChange={(e) => { setGenderScope(e.target.value as typeof genderScope); setProposals(null); }}
                  className="w-full h-10 px-3 rounded-md bg-muted border border-border text-sm text-foreground"
                >
                  <option value="all">All unsold ({unsoldPlayers.length})</option>
                  <option value="boys">Boys only ({unsoldPlayers.filter((p) => p.gender === "boys").length})</option>
                  <option value="girls">Girls only ({unsoldPlayers.filter((p) => p.gender === "girls").length})</option>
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
                            {p.name} · {getGenderLabel(p.gender)}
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
            <Button variant="ghost" className="h-11 sm:h-9 w-full sm:w-auto" onClick={() => setDistOpen(false)} disabled={saving}>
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
    </div>
  );
}

import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Shuffle, RotateCcw, Undo2 } from "lucide-react";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import RandomDistributionDialog from "@/components/auction/admin/RandomDistributionDialog";
import {
  formatCurrency,
  getGenderLabel,
  getPlayerTags,
  getSlotLabel,
  isMarkedUnsold,
  type Player,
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

  const unsoldPlayers = useMemo(() => players.filter((p) => isMarkedUnsold(p)), [players]);
  const allocatedPlayers = useMemo(() => players.filter((p) => p.status === "allocated"), [players]);

  const openDistribution = () => {
    setDistOpen(true);
  };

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
            disabled={teams.length === 0 || busy}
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

      {/* Shared Random Distribution Dialog */}
      <RandomDistributionDialog
        open={distOpen}
        onOpenChange={setDistOpen}
        defaultSource="unsold"
        players={players}
        slots={slots}
        teams={teams}
        onConfirm={onConfirmRandomAllocation}
      />
    </div>
  );
}

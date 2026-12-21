import { Button } from "@/components/ui/button";
import { Pencil, Undo2 } from "lucide-react";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import { computeTeamStats, formatCurrency, getGenderLabel, type Player, type Team } from "@/lib/auctionCalc";

interface Props {
  team: Team;
  players: Player[];
  highlight?: boolean;
  isAdmin?: boolean;
  onEditSoldPlayer?: (player: Player) => void;
  onUndoAllocation?: (player: Player) => void;
  onReassignAllocation?: (player: Player, newTeamId: string) => void;
  onSelectPlayer?: (player: Player) => void;
  allTeams?: Team[];
}

export default function TeamPanel({
  team,
  players,
  highlight,
  isAdmin,
  onEditSoldPlayer,
  onUndoAllocation,
  onReassignAllocation,
  onSelectPlayer,
  allTeams,
}: Props) {
  const stats = computeTeamStats(team, players);

  return (
    <div className={`scoreboard-border rounded-lg p-4 transition-all space-y-3 ${highlight ? "border-primary/40 glow-green" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xl shrink-0">{team.logo_emoji}</span>
          <div className="min-w-0">
            <h4 className="font-semibold text-sm text-foreground truncate">{team.name}</h4>
            <p className="text-[11px] text-muted-foreground">
              {stats.totalPlayers} player{stats.totalPlayers === 1 ? "" : "s"} ({stats.soldPlayers.length} sold
              {stats.allocatedPlayers.length > 0 ? `, ${stats.allocatedPlayers.length} allocated` : ""})
            </p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-display font-bold text-secondary tabular-nums">
            {formatCurrency(stats.remainingBudget)}
          </p>
          <p className="text-[10px] text-muted-foreground tabular-nums">
            Spent {formatCurrency(stats.totalSpent)} / {formatCurrency(team.budget)}
          </p>
        </div>
      </div>

      {/* Budget bar */}
      <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${stats.budgetPercent}%`,
            background:
              stats.budgetPercent > 50
                ? "hsl(var(--neon-green))"
                : stats.budgetPercent > 20
                  ? "hsl(var(--neon-gold))"
                  : "hsl(var(--destructive))",
          }}
        />
      </div>

      {/* Sold players */}
      {stats.soldPlayers.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-display tracking-wider text-muted-foreground">
            SOLD PLAYERS ({stats.soldPlayers.length})
          </p>
          <div className="space-y-1">
            {stats.soldPlayers.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 text-xs py-2 px-2.5 rounded-lg bg-muted/40"
              >
                <div
                  className={`flex items-center gap-2.5 min-w-0 flex-1 ${onSelectPlayer ? "cursor-pointer hover:opacity-85 transition-opacity" : ""}`}
                  role={onSelectPlayer ? "button" : undefined}
                  tabIndex={onSelectPlayer ? 0 : undefined}
                  onClick={onSelectPlayer ? () => onSelectPlayer(p) : undefined}
                  onKeyDown={
                    onSelectPlayer
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectPlayer(p);
                          }
                        }
                      : undefined
                  }
                >
                  <PlayerPhoto key={p.id} src={p.image_url} name={p.name} size="xs" />
                  <div className="min-w-0">
                    <p className="text-foreground/95 font-medium truncate text-[13px]">{p.name}</p>
                    <p className="text-[11px] text-muted-foreground">{getGenderLabel(p.gender)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-display font-semibold text-secondary tabular-nums">
                    {formatCurrency(p.sold_price)}
                  </span>
                  {isAdmin && onEditSoldPlayer && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 sm:h-7 px-2.5 text-xs text-primary hover:text-primary"
                      onClick={() => onEditSoldPlayer(p)}
                      title="Edit team or bid price"
                    >
                      <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Randomly allocated players (distinct from sold players, zero bid cost) */}
      {stats.allocatedPlayers.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-display tracking-wider text-accent/80">
            RANDOMLY ALLOCATED ({stats.allocatedPlayers.length})
          </p>
          <div className="space-y-1">
            {stats.allocatedPlayers.map((p) => (
              <div
                key={p.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs py-2 px-2.5 rounded-lg bg-accent/10 border border-accent/20"
              >
                <div
                  className={`flex items-center gap-2.5 min-w-0 flex-1 ${onSelectPlayer ? "cursor-pointer hover:opacity-85 transition-opacity" : ""}`}
                  role={onSelectPlayer ? "button" : undefined}
                  tabIndex={onSelectPlayer ? 0 : undefined}
                  onClick={onSelectPlayer ? () => onSelectPlayer(p) : undefined}
                  onKeyDown={
                    onSelectPlayer
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectPlayer(p);
                          }
                        }
                      : undefined
                  }
                >
                  <PlayerPhoto key={p.id} src={p.image_url} name={p.name} size="xs" />
                  <div className="min-w-0">
                    <p className="text-foreground/95 font-medium truncate text-[13px]">{p.name}</p>
                    <p className="text-[11px] text-accent">Allocated · {getGenderLabel(p.gender)}</p>
                  </div>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-2 shrink-0">
                    {allTeams && onReassignAllocation && (
                      <select
                        value={p.allocated_to_team_id ?? ""}
                        onChange={(e) => e.target.value && onReassignAllocation(p, e.target.value)}
                        className="flex-1 sm:flex-none h-9 sm:h-7 px-2 rounded bg-muted border border-border text-xs text-foreground"
                        aria-label={`Reassign ${p.name}`}
                      >
                        {allTeams.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    )}
                    {onUndoAllocation && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-9 sm:h-7 px-2.5 text-xs text-muted-foreground hover:text-destructive"
                        onClick={() => onUndoAllocation(p)}
                        title="Undo random allocation"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {stats.totalPlayers === 0 && (
        <p className="text-xs text-muted-foreground">No players assigned yet</p>
      )}
    </div>
  );
}

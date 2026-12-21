import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Play, RotateCcw, Pencil, UserX } from "lucide-react";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import { formatCurrency, getGenderLabel, getPlayerTags, isMarkedUnsold } from "@/lib/auctionCalc";

type Player = Tables<"players">;
type Team = Tables<"teams">;

interface Props {
  player: Player;
  team?: Team;
  allocatedTeam?: Team;
  slotName?: string;
  isAdmin?: boolean;
  disabled?: boolean;
  onStartBidding?: () => void;
  onMarkUnsold?: () => void;
  onReturnToPool?: () => void;
  onEditSold?: () => void;
  onSelectPlayer?: (player: Player) => void;
}

export default function PlayerCard({
  player,
  team,
  allocatedTeam,
  slotName,
  isAdmin,
  disabled,
  onStartBidding,
  onMarkUnsold,
  onReturnToPool,
  onEditSold,
  onSelectPlayer,
}: Props) {
  const markedUnsold = isMarkedUnsold(player);
  const statusBorders: Record<string, string> = {
    unsold: markedUnsold ? "border-destructive/30" : "border-border",
    bidding: "border-primary/50 glow-green",
    sold: "border-neon-gold/30",
    allocated: "border-accent/40",
    skipped: "border-destructive/30",
  };

  const tags = getPlayerTags(player);
  const statusText =
    player.status === "sold"
      ? { label: "Sold", tone: "text-secondary" }
      : player.status === "allocated"
        ? { label: "Allocated", tone: "text-accent" }
        : player.status === "bidding"
          ? { label: "Live now", tone: "text-primary" }
          : markedUnsold
            ? { label: "Unsold", tone: "text-destructive" }
            : player.status === "skipped"
              ? { label: "Skipped", tone: "text-destructive" }
              : { label: "In pool", tone: "text-muted-foreground" };

  return (
    <div className={`scoreboard-border rounded-xl p-4 transition-colors ${statusBorders[player.status] || ""}`}>
      <div
        className={`flex items-start justify-between gap-3 ${onSelectPlayer ? "cursor-pointer rounded-lg -m-1 p-1 hover:bg-muted/30 transition-colors" : ""}`}
        role={onSelectPlayer ? "button" : undefined}
        tabIndex={onSelectPlayer ? 0 : undefined}
        onClick={onSelectPlayer ? () => onSelectPlayer(player) : undefined}
        onKeyDown={
          onSelectPlayer
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectPlayer(player);
                }
              }
            : undefined
        }
      >
        <div className="flex items-start gap-3 min-w-0">
          <PlayerPhoto key={player.id} src={player.image_url} name={player.name} size="md" />
          <div className="min-w-0">
            <h4 className="font-semibold text-[15px] text-foreground truncate">{player.name}</h4>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {getGenderLabel(player.gender)}
              {player.category ? ` · ${player.category}` : ""}
              {slotName ? ` · ${slotName}` : ""}
            </p>
            {tags.length > 0 && (
              <p className="text-[11px] text-muted-foreground/80 mt-1 truncate">{tags.join(" · ")}</p>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          {player.status === "sold" ? (
            <>
              <p className="text-sm font-display font-bold text-secondary tabular-nums">
                {formatCurrency(player.sold_price)}
              </p>
              <p className="text-[11px] text-neon-green truncate max-w-[110px]">{team?.name ?? "Unknown"}</p>
            </>
          ) : player.status === "allocated" ? (
            <>
              <p className="text-xs font-medium text-accent">Allocated</p>
              <p className="text-[11px] text-foreground/80 truncate max-w-[110px]">{allocatedTeam?.name ?? "Assigned"}</p>
            </>
          ) : (
            <p className="text-sm font-medium text-foreground/90 tabular-nums">
              {formatCurrency(player.base_price)}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-border/40">
        <span className={`text-xs font-medium ${statusText.tone}`}>{statusText.label}</span>

        {isAdmin && (
          <div className="flex items-center gap-1.5">
            {player.status === "unsold" && onStartBidding && (
              <Button variant="neon" size="sm" onClick={onStartBidding} disabled={disabled} className="text-xs h-9 sm:h-8 px-3">
                <Play className="w-3.5 h-3.5 mr-1" /> Start
              </Button>
            )}
            {player.status === "unsold" && !markedUnsold && onMarkUnsold && (
              <Button variant="outline" size="sm" onClick={onMarkUnsold} className="text-xs h-9 sm:h-8 px-2.5 text-muted-foreground hover:text-destructive">
                <UserX className="w-3.5 h-3.5 mr-1" /> Unsold
              </Button>
            )}
            {(markedUnsold || player.status === "skipped") && onReturnToPool && (
              <Button variant="outline" size="sm" onClick={onReturnToPool} className="text-xs h-9 sm:h-8 px-2.5 text-muted-foreground">
                <RotateCcw className="w-3.5 h-3.5 mr-1" /> Pool
              </Button>
            )}
            {player.status === "sold" && onEditSold && (
              <Button variant="ghost" size="sm" onClick={onEditSold} className="text-xs h-9 sm:h-8 px-2.5 text-secondary">
                <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
              </Button>
            )}
            {player.status === "sold" && onReturnToPool && (
              <Button variant="ghost" size="sm" onClick={onReturnToPool} className="text-xs h-9 sm:h-8 px-2.5 text-muted-foreground">
                <RotateCcw className="w-3.5 h-3.5 mr-1" /> Pool
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

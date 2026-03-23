import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Play, RotateCcw, Check, X } from "lucide-react";

type Player = Tables<"players">;
type Team = Tables<"teams">;

interface Props {
  player: Player;
  team?: Team;
  isAdmin?: boolean;
  disabled?: boolean;
  onStartBidding?: () => void;
  onReAuction?: () => void;
}

export default function PlayerCard({ player, team, isAdmin, disabled, onStartBidding, onReAuction }: Props) {
  const statusColors: Record<string, string> = {
    unsold: "border-border",
    bidding: "border-primary/50 glow-green",
    sold: "border-neon-gold/30 glow-gold",
    skipped: "border-destructive/30",
  };

  return (
    <div className={`scoreboard-border rounded-lg p-4 transition-all duration-300 ${statusColors[player.status] || ""}`}>
      <div className="flex items-start justify-between">
        <div className="min-w-0">
          <h4 className="font-semibold text-foreground truncate">{player.name}</h4>
          <p className="text-xs text-muted-foreground mt-0.5">{player.category}</p>
        </div>
        <div className="text-right shrink-0 ml-2">
          {player.status === "sold" ? (
            <>
              <p className="text-sm font-display font-bold text-secondary tabular-nums">₹{player.sold_price}L</p>
              <p className="text-xs text-neon-green truncate max-w-[100px]">{team?.name}</p>
            </>
          ) : (
            <p className="text-sm font-display text-muted-foreground tabular-nums">₹{player.base_price}L</p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between mt-3">
        <span className={`text-xs font-display tracking-wider px-2 py-0.5 rounded ${
          player.status === "sold" ? "bg-neon-gold/10 text-secondary" :
          player.status === "bidding" ? "bg-primary/10 text-primary" :
          player.status === "skipped" ? "bg-destructive/10 text-destructive" :
          "bg-muted text-muted-foreground"
        }`}>
          {player.status.toUpperCase()}
        </span>

        {isAdmin && player.status === "unsold" && (
          <Button variant="neon" size="sm" onClick={onStartBidding} disabled={disabled} className="text-xs h-7 px-2">
            <Play className="w-3 h-3 mr-1" /> Start
          </Button>
        )}
        {isAdmin && (player.status === "sold" || player.status === "skipped") && (
          <Button variant="ghost" size="sm" onClick={onReAuction} className="text-xs h-7 px-2 text-muted-foreground">
            <RotateCcw className="w-3 h-3 mr-1" /> Re-auction
          </Button>
        )}
      </div>
    </div>
  );
}

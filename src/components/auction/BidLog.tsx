import React from "react";
import type { Tables } from "@/integrations/supabase/types";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import { formatCurrency } from "@/lib/auctionCalc";

type Bid = Tables<"bids">;
type Team = Tables<"teams">;
type Player = Tables<"players">;

interface Props {
  bids: Bid[];
  teams: Team[];
  players: Player[];
  onSelectPlayer?: (player: Player) => void;
}

const BidLog = React.forwardRef<HTMLDivElement, Props>(function BidLog(
  { bids, teams, players, onSelectPlayer },
  ref
) {
  if (bids.length === 0) {
    return (
      <div ref={ref}>
        <p className="text-xs text-muted-foreground">No bids yet</p>
      </div>
    );
  }

  return (
    <div ref={ref} className="space-y-1.5">
      {bids.map((bid, i) => {
        const team = teams.find((t) => t.id === bid.team_id);
        const player = players.find((p) => p.id === bid.player_id);
        const clickable = Boolean(player && onSelectPlayer);
        return (
          <div
            key={bid.id}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable && player ? () => onSelectPlayer?.(player) : undefined}
            onKeyDown={
              clickable && player
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectPlayer?.(player);
                    }
                  }
                : undefined
            }
            className={`flex items-center justify-between gap-2.5 text-xs py-1.5 px-2.5 rounded-lg transition-colors ${
              i === 0 ? "bg-primary/5 text-foreground" : "text-muted-foreground bg-muted/20"
            } ${clickable ? "cursor-pointer hover:bg-muted/50" : ""}`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <PlayerPhoto
                key={player?.id ?? bid.player_id}
                src={player?.image_url}
                name={player?.name ?? "?"}
                size="xs"
              />
              <div className="min-w-0 truncate">
                <span className="font-medium text-foreground/95">{player?.name ?? "Player"}</span>
                <span className="text-muted-foreground"> · {team?.name ?? "Team"}</span>
              </div>
            </div>
            <span className="font-display tabular-nums shrink-0 font-semibold text-secondary">
              {formatCurrency(bid.amount)}
            </span>
          </div>
        );
      })}
    </div>
  );
});

export default BidLog;

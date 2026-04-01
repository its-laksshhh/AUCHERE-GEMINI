import React from "react";
import type { Tables } from "@/integrations/supabase/types";

type Bid = Tables<"bids">;
type Team = Tables<"teams">;
type Player = Tables<"players">;

interface Props {
  bids: Bid[];
  teams: Team[];
  players: Player[];
}

const BidLog = React.forwardRef<HTMLDivElement, Props>(function BidLog({ bids, teams, players }, ref) {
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
        return (
          <div
            key={bid.id}
            className={`flex items-center justify-between text-xs py-1.5 px-2 rounded ${i === 0 ? "bg-primary/5 text-foreground" : "text-muted-foreground"}`}
          >
            <span className="truncate">
              <span className="font-medium">{team?.name}</span>
              {" → "}
              <span>{player?.name}</span>
            </span>
            <span className="font-display tabular-nums shrink-0 ml-2 font-semibold">₹{bid.amount}L</span>
          </div>
        );
      })}
    </div>
  );
});

export default BidLog;

import type { Tables } from "@/integrations/supabase/types";

type Team = Tables<"teams">;
type Player = Tables<"players">;

interface Props {
  team: Team;
  players: Player[];
  highlight?: boolean;
}

export default function TeamPanel({ team, players, highlight }: Props) {
  const spent = team.budget - team.remaining_budget;
  const budgetPercent = (team.remaining_budget / team.budget) * 100;

  return (
    <div className={`scoreboard-border rounded-lg p-3 transition-all ${highlight ? "border-primary/40 glow-green" : ""}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg">{team.logo_emoji}</span>
          <span className="font-semibold text-sm text-foreground truncate">{team.name}</span>
        </div>
        <span className="text-sm font-display font-bold text-secondary tabular-nums shrink-0">₹{team.remaining_budget}L</span>
      </div>

      {/* Budget bar */}
      <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden mb-2">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${budgetPercent}%`,
            background: budgetPercent > 50 ? "hsl(var(--neon-green))" : budgetPercent > 20 ? "hsl(var(--neon-gold))" : "hsl(var(--destructive))",
          }}
        />
      </div>

      {players.length > 0 && (
        <div className="space-y-1">
          {players.map((p) => (
            <div key={p.id} className="flex items-center justify-between text-xs">
              <span className="text-foreground/80 truncate">{p.name}</span>
              <span className="text-muted-foreground tabular-nums shrink-0 ml-2">₹{p.sold_price}L</span>
            </div>
          ))}
        </div>
      )}
      {players.length === 0 && <p className="text-xs text-muted-foreground">No players</p>}
    </div>
  );
}

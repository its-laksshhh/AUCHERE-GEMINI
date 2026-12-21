import { formatCurrency, type Player, type Team } from "@/lib/auctionCalc";
import type { Tables } from "@/integrations/supabase/types";

type AuditLog = Tables<"auction_audit_logs">;

interface Props {
  logs: AuditLog[];
  players: Player[];
  teams: Team[];
}

function describeObject(
  data: unknown,
  teams: Team[]
): string {
  if (!data || typeof data !== "object") return "—";
  const obj = data as Record<string, unknown>;
  const parts: string[] = [];
  if (obj.status) parts.push(`status: ${String(obj.status)}`);
  if (obj.sold_to_team_id) {
    const t = teams.find((x) => x.id === obj.sold_to_team_id);
    parts.push(`team: ${t?.name ?? "Unknown"}`);
  }
  if (obj.sold_price != null) parts.push(`bid: ${formatCurrency(Number(obj.sold_price))}`);
  if (obj.allocated_to_team_id) {
    const t = teams.find((x) => x.id === obj.allocated_to_team_id);
    parts.push(`allocated: ${t?.name ?? "Unknown"}`);
  }
  if (obj.budget != null) parts.push(`budget: ${formatCurrency(Number(obj.budget))}`);
  return parts.length > 0 ? parts.join(", ") : "—";
}

export default function AuditLogPanel({ logs, players, teams }: Props) {
  if (logs.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">No auction changes recorded yet.</p>
    );
  }

  return (
    <div className="overflow-x-auto border border-border/50 rounded-lg max-h-[300px] overflow-y-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-card border-b border-border/60">
          <tr className="text-muted-foreground">
            <th className="text-left p-2.5 font-display text-[10px]">Time</th>
            <th className="text-left p-2.5 font-display text-[10px]">Action</th>
            <th className="text-left p-2.5 font-display text-[10px]">Player</th>
            <th className="text-left p-2.5 font-display text-[10px]">Previous</th>
            <th className="text-left p-2.5 font-display text-[10px]">Updated</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => {
            const player = log.player_id ? players.find((p) => p.id === log.player_id) : null;
            return (
              <tr key={log.id} className="border-b border-border/30 last:border-0">
                <td className="p-2.5 text-muted-foreground whitespace-nowrap">
                  {new Date(log.created_at).toLocaleTimeString()}
                </td>
                <td className="p-2.5 font-display text-[10px] text-primary">
                  {log.action.replace(/_/g, " ").toUpperCase()}
                </td>
                <td className="p-2.5 text-foreground/90">{player?.name ?? "—"}</td>
                <td className="p-2.5 text-muted-foreground">{describeObject(log.previous_data, teams)}</td>
                <td className="p-2.5 text-foreground/90">{describeObject(log.new_data, teams)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

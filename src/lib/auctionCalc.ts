import type { Tables } from "@/integrations/supabase/types";

export type Player = Tables<"players">;
export type Team = Tables<"teams">;
export type Slot = Tables<"slots">;

export interface TeamStats {
  team: Team;
  soldPlayers: Player[];
  allocatedPlayers: Player[];
  totalPlayers: number;
  totalSpent: number;
  remainingBudget: number;
  budgetPercent: number;
}

/**
 * Computes consistent team financials directly from persisted player records.
 * Randomly allocated players are kept distinct from sold players and do NOT
 * deduct from team purse.
 */
export function computeTeamStats(team: Team, players: Player[]): TeamStats {
  const soldPlayers = players.filter(
    (p) => p.status === "sold" && p.sold_to_team_id === team.id
  );
  const allocatedPlayers = players.filter(
    (p) => p.status === "allocated" && p.allocated_to_team_id === team.id
  );
  const totalSpent = soldPlayers.reduce((sum, p) => sum + (p.sold_price ?? 0), 0);
  const remainingBudget = Math.max(0, team.budget - totalSpent);
  const budgetPercent = team.budget > 0 ? Math.max(0, Math.min(100, (remainingBudget / team.budget) * 100)) : 0;

  return {
    team,
    soldPlayers,
    allocatedPlayers,
    totalPlayers: soldPlayers.length + allocatedPlayers.length,
    totalSpent,
    remainingBudget,
    budgetPercent,
  };
}

export function formatCurrency(amount: number | null | undefined): string {
  if (amount == null) return "—";
  return `₹${amount.toLocaleString("en-IN")}L`;
}

export function getPlayerTags(player: Player): string[] {
  const tags: string[] = [];
  if (player.batting_hand) tags.push(`${player.batting_hand}-hand Bat`);
  if (player.bowling_type) {
    tags.push(player.bowling_arm ? `${player.bowling_arm}-arm ${player.bowling_type}` : player.bowling_type);
  } else if (player.bowling_arm) {
    tags.push(`${player.bowling_arm}-arm Bowler`);
  }
  if (player.is_wicketkeeper === true) tags.push("WK");
  if (
    player.player_role &&
    !tags.some((t) => t.toLowerCase().includes(player.player_role!.toLowerCase()))
  ) {
    tags.push(player.player_role);
  }
  return tags;
}

export function getSlotLabel(player: Player, slots: Slot[]): string {
  if (player.slot_id) {
    const found = slots.find((s) => s.id === player.slot_id);
    if (found) return found.name;
  }
  return "General";
}

export function isMarkedUnsold(player: Player): boolean {
  return player.status === "unsold" && Boolean(player.marked_unsold_at);
}

export function isAuctionPoolPlayer(player: Player): boolean {
  return player.status === "unsold" && !player.marked_unsold_at;
}

export type DistributionSource = "unsold" | "general" | "both";

/**
 * Returns deduplicated players eligible for random distribution.
 * Strictly excludes sold, allocated, bidding, or already-assigned players.
 */
export function getDistributablePlayers(
  players: Player[],
  source: DistributionSource,
  genderScope: "all" | "boys" | "girls" = "all"
): Player[] {
  const seen = new Set<string>();
  const eligible: Player[] = [];
  for (const p of players) {
    if (seen.has(p.id)) continue;
    if (p.status !== "unsold" || p.sold_to_team_id || p.allocated_to_team_id) continue;
    if (genderScope !== "all" && p.gender !== genderScope) continue;
    const inUnsold = isMarkedUnsold(p);
    const inGeneral = !p.slot_id;
    const matchesSource =
      source === "unsold"
        ? inUnsold
        : source === "general"
          ? inGeneral
          : inUnsold || inGeneral;
    if (!matchesSource) continue;
    seen.add(p.id);
    eligible.push(p);
  }
  return eligible;
}

export interface RandomAllocationProposal {
  player: Player;
  team: Team;
}

/**
 * Generates an even random distribution of eligible unsold players across
 * the selected teams using Fisher-Yates shuffle + round-robin assignment.
 * Guarantees counts differ by at most 1 across participating teams.
 */
export function buildRandomAllocation(
  eligiblePlayers: Player[],
  selectedTeams: Team[]
): RandomAllocationProposal[] {
  if (eligiblePlayers.length === 0 || selectedTeams.length === 0) return [];

  const shuffledPlayers = [...eligiblePlayers];
  for (let i = shuffledPlayers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledPlayers[i], shuffledPlayers[j]] = [shuffledPlayers[j], shuffledPlayers[i]];
  }

  const shuffledTeams = [...selectedTeams];
  for (let i = shuffledTeams.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledTeams[i], shuffledTeams[j]] = [shuffledTeams[j], shuffledTeams[i]];
  }

  return shuffledPlayers.map((player, index) => ({
    player,
    team: shuffledTeams[index % shuffledTeams.length],
  }));
}

export function getGenderLabel(gender: string | null | undefined): string {
  return gender === "girls" ? "Girls" : "Boys";
}

export function getRpcErrorMessage(error: unknown, fallback = "Operation failed"): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as { message: unknown }).message ?? "");
    if (msg.includes("Could not find the function") || msg.includes("PGRST202") || msg.includes("PGRST205")) {
      return `${msg} — Please apply the latest SQL migration (supabase/migrations/20261219010000_host_management_features.sql) in your Supabase SQL Editor.`;
    }
    return msg || fallback;
  }
  return fallback;
}

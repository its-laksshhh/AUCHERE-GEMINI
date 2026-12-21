import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Tables } from "@/integrations/supabase/types";
import PlayerCard from "@/components/auction/PlayerCard";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import PlayerDetailsDialog from "@/components/auction/PlayerDetailsDialog";
import TeamPanel from "@/components/auction/TeamPanel";
import BidLog from "@/components/auction/BidLog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Gavel, Users, Trophy, ListFilter, Search } from "lucide-react";
import {
  computeTeamStats,
  formatCurrency,
  getGenderLabel,
  getPlayerTags,
  getSlotLabel,
  isAuctionPoolPlayer,
  isMarkedUnsold,
  type Player,
  type Slot,
  type Team,
} from "@/lib/auctionCalc";

type Room = Tables<"rooms">;
type Bid = Tables<"bids">;

async function fetchAllRoomPlayers(roomId: string): Promise<Player[]> {
  const PAGE = 1000;
  let from = 0;
  const all: Player[] = [];
  while (true) {
    const { data, error } = await supabase
      .from("players")
      .select("*")
      .eq("room_id", roomId)
      .order("name", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

/**
 * Clean, read-only participant live auction view.
 * No timer, no bid controls, and no host administrative actions.
 */
export default function TeamRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const { user, loading: authLoading } = useAuth();
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [bids, setBids] = useState<Bid[]>([]);
  const [loading, setLoading] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);

  // Read-only Players tab filters
  const [playerSearch, setPlayerSearch] = useState("");
  const [genderFilter, setGenderFilter] = useState<"all" | "boys" | "girls">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pool" | "sold" | "unsold">("all");
  const [slotFilter, setSlotFilter] = useState<string>("all");

  const fetchingRef = useRef(false);
  const pendingRefetchRef = useRef(false);

  const fetchData = useCallback(async () => {
    if (!roomId || !user) return;
    if (fetchingRef.current) {
      // Queue one follow-up fetch so rapid back-to-back Realtime updates (e.g.
      // player status update + room current_player_id update) are never dropped.
      pendingRefetchRef.current = true;
      return;
    }
    fetchingRef.current = true;
    try {
      const [roomRes, allPlayers, teamsRes, bidsRes, slotsRes] = await Promise.all([
        supabase.from("rooms").select("*").eq("id", roomId).maybeSingle(),
        fetchAllRoomPlayers(roomId).catch(() => null),
        supabase.from("teams").select("*").eq("room_id", roomId).order("name"),
        supabase.from("bids").select("*").eq("room_id", roomId).order("created_at", { ascending: false }).limit(20),
        supabase.from("slots").select("*").eq("room_id", roomId).order("sort_order").order("name"),
      ]);

      if (roomRes.error) {
        setRoomError(roomRes.error.message);
      } else {
        setRoomError(null);
      }
      if (roomRes.data) setRoom(roomRes.data);
      // Only overwrite players on a successful fetch so transient errors never blank photos.
      if (allPlayers !== null) setPlayers(allPlayers);
      if (teamsRes.data) setTeams(teamsRes.data);
      if (bidsRes.data) setBids(bidsRes.data);
      if (!slotsRes.error && slotsRes.data) setSlots(slotsRes.data);
    } finally {
      fetchingRef.current = false;
      setLoading(false);
      if (pendingRefetchRef.current) {
        pendingRefetchRef.current = false;
        void fetchData();
      }
    }
  }, [roomId, user]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // Refetch when mobile tab regains focus or network reconnects so photos/state stay fresh.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchData();
      }
    };
    const onOnline = () => void fetchData();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [fetchData]);

  // Live Supabase Realtime sync (read-only participant view)
  useEffect(() => {
    if (!roomId) return;
    const channel = supabase
      .channel(`team-room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bids", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "slots", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, fetchData]);

  // Keep the open player details dialog synced if the player record updates live.
  const activeDetailPlayer = useMemo(() => {
    if (!selectedPlayer) return null;
    return players.find((p) => p.id === selectedPlayer.id) ?? selectedPlayer;
  }, [selectedPlayer, players]);

  const myTeam = useMemo(
    () => (user ? teams.find((t) => t.user_id === user.id) ?? null : null),
    [teams, user]
  );

  const myStats = useMemo(
    () => (myTeam ? computeTeamStats(myTeam, players) : null),
    [myTeam, players]
  );

  const currentPlayer = useMemo(() => {
    if (!room?.current_player_id) return null;
    const found = players.find((p) => p.id === room.current_player_id);
    return found && found.status === "bidding" ? found : null;
  }, [room, players]);

  const soldPlayers = useMemo(() => players.filter((p) => p.status === "sold"), [players]);
  const allocatedPlayers = useMemo(() => players.filter((p) => p.status === "allocated"), [players]);
  const poolPlayers = useMemo(() => players.filter((p) => isAuctionPoolPlayer(p)), [players]);

  const filteredPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    return players.filter((p) => {
      if (genderFilter !== "all" && p.gender !== genderFilter) return false;
      if (slotFilter === "general" && p.slot_id) return false;
      if (slotFilter !== "all" && slotFilter !== "general" && p.slot_id !== slotFilter) return false;
      if (statusFilter === "pool" && !isAuctionPoolPlayer(p)) return false;
      if (statusFilter === "sold" && p.status !== "sold") return false;
      if (statusFilter === "unsold" && !isMarkedUnsold(p)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q) ||
        (p.player_role ?? "").toLowerCase().includes(q)
      );
    });
  }, [players, genderFilter, slotFilter, statusFilter, playerSearch]);

  if (authLoading || loading) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center">
        <div className="font-display text-primary text-glow-green tracking-widest animate-pulse">
          Loading Auction...
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center p-6">
        <div className="scoreboard-border rounded-xl p-6 max-w-md w-full text-center space-y-3">
          <h1 className="font-display text-lg text-destructive tracking-wider">ROOM NOT FOUND</h1>
          <p className="text-sm text-muted-foreground">
            {roomError ? roomError : "Check your room code and try again."}
          </p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/">Back to Home</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen stadium-gradient flex flex-col">
      <header className="border-b border-border/50 px-4 py-3 flex items-center justify-between gap-3 shrink-0 bg-background/60 backdrop-blur-sm">
        <div className="min-w-0">
          <h1 className="font-display text-base font-bold text-neon-green tracking-wider truncate">
            {room.name}
          </h1>
          <p className="text-xs text-muted-foreground truncate">
            {myTeam ? `${myTeam.logo_emoji} ${myTeam.name}` : "Spectator View"}
          </p>
        </div>
        {myStats && (
          <div className="text-right shrink-0">
            <p className="text-[10px] text-muted-foreground font-display tracking-wider">REMAINING PURSE</p>
            <p className="text-lg font-display font-bold text-secondary tabular-nums">
              {formatCurrency(myStats.remainingBudget)}
            </p>
            <p className="text-[10px] text-muted-foreground tabular-nums">
              Spent {formatCurrency(myStats.totalSpent)}
            </p>
          </div>
        )}
      </header>

      <Tabs defaultValue="auction" className="flex-1 flex flex-col overflow-hidden">
        <TabsList className="shrink-0 mx-4 mt-3 bg-muted/50 border border-border/50">
          <TabsTrigger value="auction" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Gavel className="w-3.5 h-3.5" /> Live
          </TabsTrigger>
          <TabsTrigger value="players" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <ListFilter className="w-3.5 h-3.5" /> Players
          </TabsTrigger>
          <TabsTrigger value="teams" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Users className="w-3.5 h-3.5" /> Teams
          </TabsTrigger>
          <TabsTrigger value="results" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Trophy className="w-3.5 h-3.5" /> Results
          </TabsTrigger>
        </TabsList>

        <TabsContent value="auction" className="flex-1 overflow-y-auto p-4 space-y-5 mt-0 max-w-4xl w-full mx-auto">
          {currentPlayer ? (
            <div className="scoreboard-border rounded-xl p-5 sm:p-6 glow-green animate-fade-in-up space-y-3">
              <div
                className="flex items-start gap-4 cursor-pointer rounded-lg -m-1 p-1 hover:bg-muted/20 transition-colors"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedPlayer(currentPlayer)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedPlayer(currentPlayer);
                  }
                }}
              >
                <PlayerPhoto
                  key={currentPlayer.id}
                  src={currentPlayer.image_url}
                  name={currentPlayer.name}
                  size="xl"
                  priority
                />
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-display tracking-widest text-primary">NOW BIDDING</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                      currentPlayer.gender === "girls" ? "bg-pink-500/15 text-pink-300" : "bg-accent/15 text-accent"
                    }`}>
                      {getGenderLabel(currentPlayer.gender)}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                      {getSlotLabel(currentPlayer, slots)}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-display font-bold text-foreground break-words">
                    {currentPlayer.name}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {currentPlayer.category || "No category"} • Base Price: {formatCurrency(currentPlayer.base_price)}
                    {getPlayerTags(currentPlayer).length > 0 ? ` • ${getPlayerTags(currentPlayer).join(" • ")}` : ""}
                  </p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground pt-2 border-t border-border/50">
                Bidding is conducted live by the auction host. Tap player to view photo details.
              </p>
            </div>
          ) : (
            <div className="scoreboard-border rounded-xl p-8 text-center">
              <p className="font-display text-sm text-muted-foreground tracking-wider">
                {room.status === "lobby" ? "WAITING FOR AUCTION TO START..." : "WAITING FOR NEXT PLAYER..."}
              </p>
            </div>
          )}

          {myTeam && myStats && (
            <div className="space-y-3">
              <h3 className="font-display text-xs tracking-widest text-muted-foreground">
                MY SQUAD ({myStats.totalPlayers})
              </h3>
              {myStats.totalPlayers === 0 ? (
                <p className="text-sm text-muted-foreground">No players assigned to your team yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {myStats.soldPlayers.map((p) => (
                    <PlayerCard
                      key={p.id}
                      player={p}
                      team={myTeam}
                      slotName={getSlotLabel(p, slots)}
                      onSelectPlayer={setSelectedPlayer}
                    />
                  ))}
                  {myStats.allocatedPlayers.map((p) => (
                    <PlayerCard
                      key={p.id}
                      player={p}
                      allocatedTeam={myTeam}
                      slotName={getSlotLabel(p, slots)}
                      onSelectPlayer={setSelectedPlayer}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            <h3 className="font-display text-xs tracking-widest text-muted-foreground">RECENT SALES</h3>
            <BidLog
              bids={bids.slice(0, 10)}
              teams={teams}
              players={players}
              onSelectPlayer={setSelectedPlayer}
            />
          </div>
        </TabsContent>

        <TabsContent value="players" className="flex-1 overflow-y-auto p-4 space-y-4 mt-0 max-w-4xl w-full mx-auto">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs tracking-widest text-muted-foreground">
                PLAYERS ({filteredPlayers.length})
              </h3>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {poolPlayers.length} in pool
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  placeholder="Search player or role..."
                  className="pl-9 bg-muted border-border text-sm h-10"
                />
              </div>
              <div className="grid grid-cols-3 sm:flex gap-2">
                <select
                  value={genderFilter}
                  onChange={(e) => setGenderFilter(e.target.value as typeof genderFilter)}
                  className="h-10 px-2.5 rounded-md bg-muted border border-border text-xs text-foreground"
                  aria-label="Filter by group"
                >
                  <option value="all">All groups</option>
                  <option value="boys">Boys</option>
                  <option value="girls">Girls</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="h-10 px-2.5 rounded-md bg-muted border border-border text-xs text-foreground"
                  aria-label="Filter by status"
                >
                  <option value="all">All status</option>
                  <option value="pool">In pool</option>
                  <option value="sold">Sold</option>
                  <option value="unsold">Unsold</option>
                </select>
                <select
                  value={slotFilter}
                  onChange={(e) => setSlotFilter(e.target.value)}
                  className="h-10 px-2.5 rounded-md bg-muted border border-border text-xs text-foreground"
                  aria-label="Filter by slot"
                >
                  <option value="all">All slots</option>
                  <option value="general">General</option>
                  {slots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {filteredPlayers.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              No players match your filter.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredPlayers.map((p) => {
                const soldTeam = p.sold_to_team_id
                  ? teams.find((t) => t.id === p.sold_to_team_id)
                  : undefined;
                const allocatedTeam = p.allocated_to_team_id
                  ? teams.find((t) => t.id === p.allocated_to_team_id)
                  : undefined;
                return (
                  <PlayerCard
                    key={p.id}
                    player={p}
                    team={soldTeam}
                    allocatedTeam={allocatedTeam}
                    slotName={getSlotLabel(p, slots)}
                    onSelectPlayer={setSelectedPlayer}
                  />
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="teams" className="flex-1 overflow-y-auto p-4 space-y-3 mt-0 max-w-4xl w-full mx-auto">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground">
            ALL TEAMS ({teams.length})
          </h3>
          {teams.map((team) => (
            <TeamPanel
              key={team.id}
              team={team}
              players={players}
              highlight={team.id === myTeam?.id}
              onSelectPlayer={setSelectedPlayer}
            />
          ))}
        </TabsContent>

        <TabsContent value="results" className="flex-1 overflow-y-auto p-4 space-y-5 mt-0 max-w-4xl w-full mx-auto">
          <div className="space-y-3">
            <h3 className="font-display text-xs tracking-widest text-muted-foreground">
              SOLD PLAYERS ({soldPlayers.length})
            </h3>
            {soldPlayers.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">No players sold yet</p>
            ) : (
              <div className="scoreboard-border rounded-xl overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/50 text-muted-foreground">
                      <th className="text-left p-3 font-medium text-xs font-display tracking-wider">Player</th>
                      <th className="text-left p-3 font-medium text-xs font-display tracking-wider">Team</th>
                      <th className="text-right p-3 font-medium text-xs font-display tracking-wider">Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {soldPlayers.map((p) => {
                      const team = teams.find((t) => t.id === p.sold_to_team_id);
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedPlayer(p)}
                          className="border-b border-border/30 last:border-0 cursor-pointer hover:bg-muted/30 transition-colors"
                        >
                          <td className="p-3">
                            <div className="flex items-center gap-2.5">
                              <PlayerPhoto key={p.id} src={p.image_url} name={p.name} size="xs" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-medium text-foreground">{p.name}</span>
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${
                                    p.gender === "girls" ? "bg-pink-500/15 text-pink-300" : "bg-accent/15 text-accent"
                                  }`}>
                                    {getGenderLabel(p.gender)}
                                  </span>
                                </div>
                                <div className="text-xs text-muted-foreground">{p.category || "—"}</div>
                              </div>
                            </div>
                          </td>
                          <td className="p-3 text-foreground/80">
                            {team?.logo_emoji} {team?.name}
                          </td>
                          <td className="p-3 text-right font-display font-bold text-secondary tabular-nums">
                            {formatCurrency(p.sold_price)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {allocatedPlayers.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-xs tracking-widest text-accent">
                RANDOMLY ALLOCATED ({allocatedPlayers.length})
              </h3>
              <div className="scoreboard-border rounded-xl overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/50 text-muted-foreground">
                      <th className="text-left p-3 font-medium text-xs font-display tracking-wider">Player</th>
                      <th className="text-left p-3 font-medium text-xs font-display tracking-wider">Assigned Team</th>
                      <th className="text-right p-3 font-medium text-xs font-display tracking-wider">Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allocatedPlayers.map((p) => {
                      const team = teams.find((t) => t.id === p.allocated_to_team_id);
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedPlayer(p)}
                          className="border-b border-border/30 last:border-0 cursor-pointer hover:bg-muted/30 transition-colors"
                        >
                          <td className="p-3">
                            <div className="flex items-center gap-2.5">
                              <PlayerPhoto key={p.id} src={p.image_url} name={p.name} size="xs" />
                              <span className="font-medium text-foreground">{p.name}</span>
                            </div>
                          </td>
                          <td className="p-3 text-foreground/80">{team?.logo_emoji} {team?.name}</td>
                          <td className="p-3 text-right">
                            <span className="text-[10px] font-display px-2 py-0.5 rounded bg-accent/15 text-accent">
                              ALLOCATED
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <PlayerDetailsDialog
        player={activeDetailPlayer}
        open={Boolean(activeDetailPlayer)}
        onOpenChange={(open) => {
          if (!open) setSelectedPlayer(null);
        }}
        slots={slots}
        teams={teams}
      />
    </div>
  );
}

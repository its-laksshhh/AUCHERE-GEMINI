import { useEffect, useState, useCallback, useRef } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import PlayerCard from "@/components/auction/PlayerCard";
import TeamPanel from "@/components/auction/TeamPanel";
import BidLog from "@/components/auction/BidLog";
import AuctionTimer from "@/components/auction/AuctionTimer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Gavel, Users, Trophy } from "lucide-react";

type Room = Tables<"rooms">;
type Player = Tables<"players">;
type Team = Tables<"teams">;
type Bid = Tables<"bids">;

export default function TeamRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const { user } = useAuth();
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [bids, setBids] = useState<Bid[]>([]);
  const [myTeam, setMyTeam] = useState<Team | null>(null);
  const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null);
  const [customBid, setCustomBid] = useState("");
  const [timerActive, setTimerActive] = useState(false);
  const [timeLeft, setTimeLeft] = useState(15);
  const [bidding, setBidding] = useState(false);

  // Ref to prevent double-fetching
  const fetchingRef = useRef(false);

  const fetchData = useCallback(async () => {
    if (!roomId || !user) return;
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const [roomRes, playersRes, teamsRes, bidsRes] = await Promise.all([
        supabase.from("rooms").select().eq("id", roomId).single(),
        supabase.from("players").select().eq("room_id", roomId).order("slot").order("name"),
        supabase.from("teams").select().eq("room_id", roomId),
        supabase.from("bids").select().eq("room_id", roomId).order("created_at", { ascending: false }),
      ]);
      if (roomRes.data) {
        setRoom(roomRes.data);
        if (roomRes.data.status === "live" && roomRes.data.current_player_id) {
          const cp = playersRes.data?.find((p) => p.id === roomRes.data.current_player_id);
          if (cp && cp.status === "bidding") {
            setCurrentPlayer(cp);
            if (roomRes.data.timer_enabled) {
              const endAt = roomRes.data.timer_end_at ? new Date(roomRes.data.timer_end_at).getTime() : 0;
              const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
              if (remaining > 0) {
                setTimeLeft(remaining);
                setTimerActive(true);
              } else {
                setTimeLeft(0);
                setTimerActive(false);
              }
            } else {
              setTimerActive(false);
            }
          } else {
            setCurrentPlayer(null);
            setTimerActive(false);
          }
        } else {
          setCurrentPlayer(null);
          setTimerActive(false);
        }
      }
      if (playersRes.data) setPlayers(playersRes.data);
      if (teamsRes.data) {
        setTeams(teamsRes.data);
        const mine = teamsRes.data.find((t) => t.user_id === user.id);
        if (mine) setMyTeam(mine);
      }
      if (bidsRes.data) setBids(bidsRes.data);
    } finally {
      fetchingRef.current = false;
    }
  }, [roomId, user]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!roomId) return;
    const channel = supabase
      .channel(`team-room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bids", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [roomId, fetchData]);

  useEffect(() => {
    if (!timerActive || timeLeft <= 0) return;
    const interval = setInterval(() => {
      setTimeLeft((t) => (t <= 1 ? 0 : t - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [timerActive]);

  const placeBid = async (amount: number) => {
    if (!currentPlayer || !myTeam || !roomId || bidding) return;
    if (amount > myTeam.remaining_budget) {
      toast.error("Insufficient budget!");
      return;
    }
    const currentBids = bids.filter((b) => b.player_id === currentPlayer.id);
    const highest = currentBids.length > 0
      ? Math.max(...currentBids.map((b) => b.amount))
      : currentPlayer.base_price - (room?.bid_increment || 200);
    if (amount <= highest) {
      toast.error("Bid must be higher than current bid!");
      return;
    }
    setBidding(true);
    try {
      const { error } = await supabase.from("bids").insert({
        room_id: roomId,
        player_id: currentPlayer.id,
        team_id: myTeam.id,
        amount,
      });
      if (error) { toast.error(error.message); return; }
      toast.success(`Bid placed: ₹${amount}L`);
      setCustomBid("");
    } finally {
      setBidding(false);
    }
  };

  const currentBids = currentPlayer ? bids.filter((b) => b.player_id === currentPlayer.id) : [];
  const highestBid = currentBids.length > 0 ? Math.max(...currentBids.map((b) => b.amount)) : 0;
  const highestBidder = currentBids.length > 0 ? currentBids.reduce((max, b) => (b.amount > max.amount ? b : max), currentBids[0]) : null;
  const increment = room?.bid_increment || 200;
  const nextBid = highestBid > 0 ? highestBid + increment : (currentPlayer?.base_price || 200);
  const mySquad = players.filter((p) => p.sold_to_team_id === myTeam?.id);
  const soldPlayers = players.filter((p) => p.status === "sold");
  const isPhysicalMode = room?.auction_mode === "physical";
  const isTimerEnabled = room?.timer_enabled ?? true;

  if (!room || !myTeam) return (
    <div className="min-h-screen stadium-gradient flex items-center justify-center text-muted-foreground">
      <div className="text-center">
        <div className="font-display text-primary text-glow-green tracking-widest animate-pulse mb-2">Loading...</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen stadium-gradient flex flex-col">
      <header className="border-b border-border/50 px-4 py-3 flex items-center justify-between shrink-0">
        <div>
          <h1 className="font-display text-base font-bold text-neon-green tracking-wider">{room.name}</h1>
          <p className="text-xs text-muted-foreground">{myTeam.logo_emoji} {myTeam.name}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-muted-foreground font-display tracking-wider">BUDGET</p>
          <p className="text-lg font-display font-bold text-secondary tabular-nums">₹{myTeam.remaining_budget}L</p>
        </div>
      </header>

      <Tabs defaultValue="auction" className="flex-1 flex flex-col overflow-hidden">
        <TabsList className="shrink-0 mx-4 mt-3 bg-muted/50 border border-border/50">
          <TabsTrigger value="auction" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Gavel className="w-3.5 h-3.5" /> Auction
          </TabsTrigger>
          <TabsTrigger value="teams" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Users className="w-3.5 h-3.5" /> Teams
          </TabsTrigger>
          <TabsTrigger value="results" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Trophy className="w-3.5 h-3.5" /> Results
          </TabsTrigger>
        </TabsList>

        <TabsContent value="auction" className="flex-1 overflow-y-auto p-4 space-y-4 mt-0">
          {currentPlayer ? (
            <div className="scoreboard-border rounded-xl p-5 glow-green animate-fade-in-up">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="text-[10px] font-display tracking-widest text-primary/70 mb-1">NOW BIDDING</p>
                  <h2 className="text-xl font-display font-bold text-foreground">{currentPlayer.name}</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {currentPlayer.category} • Base: ₹{currentPlayer.base_price}L
                    {(currentPlayer as any).batting_hand && ` • ${(currentPlayer as any).batting_hand}-hand`}
                    {(currentPlayer as any).bowling_type && ` • ${(currentPlayer as any).bowling_arm || "Right"}-arm ${(currentPlayer as any).bowling_type}`}
                    {(currentPlayer as any).is_wicketkeeper && " • WK"}
                  </p>
                </div>
                {isTimerEnabled && <AuctionTimer timeLeft={timeLeft} total={room.timer_duration} active={timerActive} />}
              </div>

              <div className="flex items-center gap-5 mt-3 mb-5">
                <div>
                  <p className="text-[10px] text-muted-foreground font-display tracking-wider">CURRENT BID</p>
                  <p className="text-2xl font-display font-bold text-secondary text-glow-gold tabular-nums bid-pulse">
                    ₹{highestBid || currentPlayer.base_price}L
                  </p>
                </div>
                {highestBidder && (
                  <div>
                    <p className="text-[10px] text-muted-foreground font-display tracking-wider">LEADING</p>
                    <p className={`text-base font-semibold ${highestBidder.team_id === myTeam.id ? "text-neon-green" : "text-destructive"}`}>
                      {highestBidder.team_id === myTeam.id ? "YOU! 🎉" : teams.find((t) => t.id === highestBidder.team_id)?.name}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {!isPhysicalMode && (
                  <div className="flex gap-2 flex-wrap">
                    {[nextBid, nextBid + increment, nextBid + increment * 2].map((amount) => (
                      <Button
                        key={amount}
                        variant="bid"
                        size="lg"
                        onClick={() => placeBid(amount)}
                        disabled={amount > myTeam.remaining_budget || bidding}
                        className="flex-1 min-w-[90px] text-sm"
                      >
                        ₹{amount}L
                      </Button>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    type="number"
                    value={customBid}
                    onChange={(e) => setCustomBid(e.target.value)}
                    placeholder={isPhysicalMode ? "Enter final bid amount" : "Custom amount"}
                    className="bg-muted border-border font-display text-sm"
                  />
                  <Button
                    variant="neon"
                    onClick={() => customBid && placeBid(parseInt(customBid))}
                    disabled={!customBid || bidding}
                  >
                    BID
                  </Button>
                </div>
                {isPhysicalMode && (
                  <p className="text-xs text-muted-foreground text-center mt-1">
                    Physical mode — enter the final agreed bid amount
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="scoreboard-border rounded-xl p-8 text-center">
              <p className="font-display text-sm text-muted-foreground tracking-wider">
                {room.status === "lobby" ? "WAITING FOR AUCTION TO START..." : "WAITING FOR NEXT PLAYER..."}
              </p>
            </div>
          )}

          <div>
            <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-3">MY SQUAD ({mySquad.length})</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {mySquad.map((p) => (
                <PlayerCard key={p.id} player={p} isAdmin={false} />
              ))}
              {mySquad.length === 0 && <p className="text-sm text-muted-foreground col-span-2">No players yet</p>}
            </div>
          </div>

          <div>
            <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-3">RECENT BIDS</h3>
            <BidLog bids={bids.slice(0, 10)} teams={teams} players={players} />
          </div>
        </TabsContent>

        <TabsContent value="teams" className="flex-1 overflow-y-auto p-4 space-y-3 mt-0">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground">ALL TEAMS</h3>
          {teams.map((team) => (
            <TeamPanel key={team.id} team={team} players={players.filter((p) => p.sold_to_team_id === team.id)} highlight={team.id === myTeam.id} />
          ))}
        </TabsContent>

        <TabsContent value="results" className="flex-1 overflow-y-auto p-4 mt-0">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-3">PLAYERS BOUGHT</h3>
          {soldPlayers.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No players sold yet</p>
          ) : (
            <div className="scoreboard-border rounded-xl overflow-hidden">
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
                      <tr key={p.id} className="border-b border-border/30 last:border-0">
                        <td className="p-3">
                          <div className="font-medium text-foreground">{p.name}</div>
                          <div className="text-xs text-muted-foreground">{p.category}</div>
                        </td>
                        <td className="p-3">
                          <span className="text-foreground/80">{team?.logo_emoji} {team?.name}</span>
                        </td>
                        <td className="p-3 text-right font-display font-bold text-secondary tabular-nums">
                          ₹{p.sold_price}L
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

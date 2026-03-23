import { useEffect, useState, useCallback } from "react";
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

  const fetchData = useCallback(async () => {
    if (!roomId || !user) return;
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
          setTimerActive(true);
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
  }, [roomId, user]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Real-time
  useEffect(() => {
    if (!roomId) return;
    const channel = supabase
      .channel(`team-room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bids", filter: `room_id=eq.${roomId}` }, () => {
        fetchData();
        setTimeLeft((prev) => room?.timer_duration || 15); // Reset timer on new bid
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [roomId, fetchData, room?.timer_duration]);

  // Timer
  useEffect(() => {
    if (!timerActive || timeLeft <= 0) return;
    const interval = setInterval(() => {
      setTimeLeft((t) => (t <= 1 ? 0 : t - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [timerActive]);

  const placeBid = async (amount: number) => {
    if (!currentPlayer || !myTeam || !roomId) return;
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

    const { error } = await supabase.from("bids").insert({
      room_id: roomId,
      player_id: currentPlayer.id,
      team_id: myTeam.id,
      amount,
    });
    if (error) { toast.error(error.message); return; }
    toast.success(`Bid placed: ₹${amount}L`);
    setCustomBid("");
  };

  const currentBids = currentPlayer ? bids.filter((b) => b.player_id === currentPlayer.id) : [];
  const highestBid = currentBids.length > 0 ? Math.max(...currentBids.map((b) => b.amount)) : 0;
  const highestBidder = currentBids.length > 0 ? currentBids.reduce((max, b) => (b.amount > max.amount ? b : max), currentBids[0]) : null;
  const increment = room?.bid_increment || 200;
  const nextBid = highestBid > 0 ? highestBid + increment : (currentPlayer?.base_price || 200);
  const mySquad = players.filter((p) => p.sold_to_team_id === myTeam?.id);

  if (!room || !myTeam) return <div className="min-h-screen stadium-gradient flex items-center justify-center text-muted-foreground">Loading...</div>;

  return (
    <div className="min-h-screen stadium-gradient">
      <header className="border-b border-border/50 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="font-display text-lg font-bold text-neon-green tracking-wider">{room.name}</h1>
          <p className="text-xs text-muted-foreground">{myTeam.name}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground font-display tracking-wider">BUDGET</p>
          <p className="text-xl font-display font-bold text-secondary tabular-nums">₹{myTeam.remaining_budget}L</p>
        </div>
      </header>

      <div className="grid lg:grid-cols-[1fr_300px] gap-0 h-[calc(100vh-57px)]">
        <div className="overflow-y-auto p-4 space-y-6">
          {/* Live bidding */}
          {currentPlayer ? (
            <div className="scoreboard-border rounded-xl p-6 glow-green animate-fade-in-up">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <p className="text-xs font-display tracking-widest text-primary/70 mb-1">NOW BIDDING</p>
                  <h2 className="text-2xl font-display font-bold text-foreground">{currentPlayer.name}</h2>
                  <p className="text-sm text-muted-foreground mt-1">{currentPlayer.category} • Base: ₹{currentPlayer.base_price}L</p>
                </div>
                <AuctionTimer timeLeft={timeLeft} total={room.timer_duration} active={timerActive} />
              </div>

              <div className="flex items-center gap-6 mt-4 mb-6">
                <div>
                  <p className="text-xs text-muted-foreground font-display tracking-wider">CURRENT BID</p>
                  <p className="text-3xl font-display font-bold text-secondary text-glow-gold tabular-nums bid-pulse">
                    ₹{highestBid || currentPlayer.base_price}L
                  </p>
                </div>
                {highestBidder && (
                  <div>
                    <p className="text-xs text-muted-foreground font-display tracking-wider">LEADING</p>
                    <p className={`text-lg font-semibold ${highestBidder.team_id === myTeam.id ? "text-neon-green" : "text-destructive"}`}>
                      {highestBidder.team_id === myTeam.id ? "YOU! 🎉" : teams.find((t) => t.id === highestBidder.team_id)?.name}
                    </p>
                  </div>
                )}
              </div>

              {/* Bid buttons */}
              <div className="space-y-3">
                <div className="flex gap-2 flex-wrap">
                  {[nextBid, nextBid + increment, nextBid + increment * 2].map((amount) => (
                    <Button
                      key={amount}
                      variant="bid"
                      size="lg"
                      onClick={() => placeBid(amount)}
                      disabled={amount > myTeam.remaining_budget}
                      className="flex-1 min-w-[100px]"
                    >
                      ₹{amount}L
                    </Button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    value={customBid}
                    onChange={(e) => setCustomBid(e.target.value)}
                    placeholder="Custom bid"
                    className="bg-muted border-border font-display"
                  />
                  <Button
                    variant="neon"
                    onClick={() => customBid && placeBid(parseInt(customBid))}
                    disabled={!customBid}
                  >
                    BID
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="scoreboard-border rounded-xl p-8 text-center">
              <p className="font-display text-lg text-muted-foreground tracking-wider">
                {room.status === "lobby" ? "WAITING FOR AUCTION TO START..." : "WAITING FOR NEXT PLAYER..."}
              </p>
            </div>
          )}

          {/* My Squad */}
          <div>
            <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-3">MY SQUAD ({mySquad.length})</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              {mySquad.map((p) => (
                <PlayerCard key={p.id} player={p} isAdmin={false} />
              ))}
              {mySquad.length === 0 && <p className="text-sm text-muted-foreground col-span-2">No players yet</p>}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="border-l border-border/50 overflow-y-auto p-4 space-y-4">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground">ALL TEAMS</h3>
          {teams.map((team) => (
            <TeamPanel key={team.id} team={team} players={players.filter((p) => p.sold_to_team_id === team.id)} highlight={team.id === myTeam.id} />
          ))}

          <h3 className="font-display text-xs tracking-widest text-muted-foreground mt-4">BID LOG</h3>
          <BidLog bids={bids.slice(0, 15)} teams={teams} players={players} />
        </div>
      </div>
    </div>
  );
}

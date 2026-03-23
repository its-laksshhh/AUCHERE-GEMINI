import { useEffect, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import { Plus, Play, Pause, SkipForward, RotateCcw, Users, Copy } from "lucide-react";
import PlayerCard from "@/components/auction/PlayerCard";
import TeamPanel from "@/components/auction/TeamPanel";
import BidLog from "@/components/auction/BidLog";
import AuctionTimer from "@/components/auction/AuctionTimer";

type Room = Tables<"rooms">;
type Player = Tables<"players">;
type Team = Tables<"teams">;
type Bid = Tables<"bids">;

export default function AdminRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const { user } = useAuth();
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [bids, setBids] = useState<Bid[]>([]);
  const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null);
  const [activeSlot, setActiveSlot] = useState(1);

  // Add player form
  const [newPlayerName, setNewPlayerName] = useState("");
  const [newPlayerBase, setNewPlayerBase] = useState("200");
  const [newPlayerSlot, setNewPlayerSlot] = useState("1");
  const [newPlayerCategory, setNewPlayerCategory] = useState("Batsman");

  // Timer
  const [timerActive, setTimerActive] = useState(false);
  const [timeLeft, setTimeLeft] = useState(15);

  const fetchData = useCallback(async () => {
    if (!roomId) return;
    const [roomRes, playersRes, teamsRes, bidsRes] = await Promise.all([
      supabase.from("rooms").select().eq("id", roomId).single(),
      supabase.from("players").select().eq("room_id", roomId).order("slot").order("name"),
      supabase.from("teams").select().eq("room_id", roomId),
      supabase.from("bids").select().eq("room_id", roomId).order("created_at", { ascending: false }),
    ]);
    if (roomRes.data) setRoom(roomRes.data);
    if (playersRes.data) setPlayers(playersRes.data);
    if (teamsRes.data) setTeams(teamsRes.data);
    if (bidsRes.data) setBids(bidsRes.data);

    if (roomRes.data?.current_player_id && playersRes.data) {
      const cp = playersRes.data.find((p) => p.id === roomRes.data.current_player_id);
      setCurrentPlayer(cp || null);
    }
  }, [roomId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Real-time subscriptions
  useEffect(() => {
    if (!roomId) return;

    const channel = supabase
      .channel(`admin-room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bids", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [roomId, fetchData]);

  // Timer countdown
  useEffect(() => {
    if (!timerActive || timeLeft <= 0) return;
    const interval = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setTimerActive(false);
          handleTimerEnd();
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [timerActive, timeLeft]);

  const handleTimerEnd = async () => {
    if (!currentPlayer || !roomId) return;
    const playerBids = bids.filter((b) => b.player_id === currentPlayer.id);
    if (playerBids.length > 0) {
      const highest = playerBids.reduce((max, b) => (b.amount > max.amount ? b : max), playerBids[0]);
      const team = teams.find((t) => t.id === highest.team_id);

      await supabase.from("players").update({
        status: "sold",
        sold_to_team_id: highest.team_id,
        sold_price: highest.amount,
      }).eq("id", currentPlayer.id);

      if (team) {
        await supabase.from("teams").update({
          remaining_budget: team.remaining_budget - highest.amount,
        }).eq("id", team.id);
      }

      toast.success(`SOLD! ${currentPlayer.name} to ${team?.name} for ₹${highest.amount}L`);
    } else {
      await supabase.from("players").update({ status: "unsold" }).eq("id", currentPlayer.id);
      toast.info(`${currentPlayer.name} goes unsold`);
    }

    await supabase.from("rooms").update({ current_player_id: null }).eq("id", roomId);
    setCurrentPlayer(null);
    setTimerActive(false);
    fetchData();
  };

  const handleAddPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId) return;
    const { error } = await supabase.from("players").insert({
      room_id: roomId,
      name: newPlayerName,
      base_price: parseInt(newPlayerBase),
      slot: parseInt(newPlayerSlot),
      category: newPlayerCategory,
    });
    if (error) { toast.error(error.message); return; }
    toast.success("Player added");
    setNewPlayerName("");
    fetchData();
  };

  const startBidding = async (player: Player) => {
    if (!roomId) return;
    await supabase.from("players").update({ status: "bidding" }).eq("id", player.id);
    await supabase.from("rooms").update({ current_player_id: player.id, status: "live" }).eq("id", roomId);
    setCurrentPlayer({ ...player, status: "bidding" });
    setTimeLeft(room?.timer_duration || 15);
    setTimerActive(true);
    fetchData();
  };

  const skipPlayer = async () => {
    if (!currentPlayer || !roomId) return;
    await supabase.from("players").update({ status: "skipped" }).eq("id", currentPlayer.id);
    await supabase.from("rooms").update({ current_player_id: null }).eq("id", roomId);
    setCurrentPlayer(null);
    setTimerActive(false);
    toast.info("Player skipped");
    fetchData();
  };

  const reAuction = async (player: Player) => {
    await supabase.from("players").update({ status: "unsold", sold_to_team_id: null, sold_price: null }).eq("id", player.id);
    // Delete old bids for this player
    await supabase.from("bids").delete().eq("player_id", player.id);
    toast.info(`${player.name} returned to pool`);
    fetchData();
  };

  const copyCode = () => {
    if (room?.code) {
      navigator.clipboard.writeText(room.code);
      toast.success("Room code copied!");
    }
  };

  const slots = [...new Set(players.map((p) => p.slot))].sort();
  const slotPlayers = players.filter((p) => p.slot === activeSlot);
  const currentBids = currentPlayer ? bids.filter((b) => b.player_id === currentPlayer.id) : [];
  const highestBid = currentBids.length > 0 ? currentBids.reduce((max, b) => (b.amount > max.amount ? b : max), currentBids[0]) : null;

  if (!room) return <div className="min-h-screen stadium-gradient flex items-center justify-center text-muted-foreground">Loading...</div>;

  return (
    <div className="min-h-screen stadium-gradient">
      {/* Header */}
      <header className="border-b border-border/50 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <h1 className="font-display text-lg font-bold text-neon-green tracking-wider">{room.name}</h1>
          <button onClick={copyCode} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted text-sm font-display tracking-widest text-muted-foreground hover:text-foreground transition-colors">
            <Copy className="w-3.5 h-3.5" />
            {room.code}
          </button>
        </div>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Users className="w-4 h-4" />
          {teams.length} teams
        </div>
      </header>

      <div className="grid lg:grid-cols-[1fr_320px] gap-0 h-[calc(100vh-57px)]">
        {/* Main area */}
        <div className="overflow-y-auto p-4 space-y-6">
          {/* Live Auction Panel */}
          {currentPlayer && (
            <div className="scoreboard-border rounded-xl p-6 glow-green animate-fade-in-up">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <p className="text-xs font-display tracking-widest text-primary/70 mb-1">NOW BIDDING</p>
                  <h2 className="text-2xl font-display font-bold text-foreground">{currentPlayer.name}</h2>
                  <p className="text-sm text-muted-foreground mt-1">{currentPlayer.category} • Base: ₹{currentPlayer.base_price}L</p>
                </div>
                <AuctionTimer timeLeft={timeLeft} total={room.timer_duration} active={timerActive} />
              </div>

              <div className="flex items-center gap-6 mt-4">
                <div>
                  <p className="text-xs text-muted-foreground font-display tracking-wider">CURRENT BID</p>
                  <p className="text-3xl font-display font-bold text-secondary text-glow-gold tabular-nums">
                    ₹{highestBid ? highestBid.amount : currentPlayer.base_price}L
                  </p>
                </div>
                {highestBid && (
                  <div>
                    <p className="text-xs text-muted-foreground font-display tracking-wider">HIGHEST BIDDER</p>
                    <p className="text-lg font-semibold text-neon-green">
                      {teams.find((t) => t.id === highestBid.team_id)?.name || "Unknown"}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex gap-2 mt-6">
                <Button variant="destructive" size="sm" onClick={skipPlayer}>
                  <SkipForward className="w-4 h-4 mr-1" /> Skip
                </Button>
                <Button variant="outline" size="sm" onClick={handleTimerEnd}>
                  Sell Now
                </Button>
                <Button variant="outline" size="sm" onClick={() => { setTimerActive(!timerActive); }}>
                  {timerActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </Button>
              </div>
            </div>
          )}

          {/* Slot Tabs */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              {slots.map((s) => (
                <button
                  key={s}
                  onClick={() => setActiveSlot(s)}
                  className={`px-4 py-2 rounded-lg text-sm font-display tracking-wider transition-all ${
                    activeSlot === s
                      ? "bg-primary/10 text-primary border border-primary/30"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  SLOT {s}
                </button>
              ))}
              {slots.length === 0 && (
                <p className="text-sm text-muted-foreground">No players added yet</p>
              )}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {slotPlayers.map((player) => (
                <PlayerCard
                  key={player.id}
                  player={player}
                  team={player.sold_to_team_id ? teams.find((t) => t.id === player.sold_to_team_id) : undefined}
                  onStartBidding={() => startBidding(player)}
                  onReAuction={() => reAuction(player)}
                  isAdmin
                  disabled={!!currentPlayer}
                />
              ))}
            </div>
          </div>

          {/* Add Player Form */}
          <form onSubmit={handleAddPlayer} className="scoreboard-border rounded-xl p-5">
            <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
              <Plus className="w-4 h-4" /> ADD PLAYER
            </h3>
            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs text-foreground/70">Name</Label>
                <Input value={newPlayerName} onChange={(e) => setNewPlayerName(e.target.value)} required className="bg-muted border-border mt-1" placeholder="Virat K." />
              </div>
              <div>
                <Label className="text-xs text-foreground/70">Base Price</Label>
                <Input value={newPlayerBase} onChange={(e) => setNewPlayerBase(e.target.value)} type="number" className="bg-muted border-border mt-1" />
              </div>
              <div>
                <Label className="text-xs text-foreground/70">Slot</Label>
                <Input value={newPlayerSlot} onChange={(e) => setNewPlayerSlot(e.target.value)} type="number" min="1" className="bg-muted border-border mt-1" />
              </div>
              <div>
                <Label className="text-xs text-foreground/70">Category</Label>
                <select
                  value={newPlayerCategory}
                  onChange={(e) => setNewPlayerCategory(e.target.value)}
                  className="w-full h-10 mt-1 px-3 rounded-md bg-muted border border-border text-foreground text-sm"
                >
                  <option>Batsman</option>
                  <option>Bowler</option>
                  <option>All-Rounder</option>
                  <option>Wicket-Keeper</option>
                </select>
              </div>
            </div>
            <Button type="submit" variant="neon" size="sm" className="mt-3">Add Player</Button>
          </form>
        </div>

        {/* Right sidebar */}
        <div className="border-l border-border/50 overflow-y-auto">
          <div className="p-4 space-y-4">
            <h3 className="font-display text-xs tracking-widest text-muted-foreground">TEAMS</h3>
            {teams.map((team) => (
              <TeamPanel key={team.id} team={team} players={players.filter((p) => p.sold_to_team_id === team.id)} />
            ))}

            <h3 className="font-display text-xs tracking-widest text-muted-foreground mt-6">BID LOG</h3>
            <BidLog bids={bids.slice(0, 20)} teams={teams} players={players} />
          </div>
        </div>
      </div>
    </div>
  );
}

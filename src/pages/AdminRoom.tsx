import { useEffect, useState, useCallback, useRef } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Play, Pause, SkipForward, Users, Copy, Gavel, Settings, Trophy, Trash2, Timer, Wifi, Hand } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import PlayerCard from "@/components/auction/PlayerCard";
import TeamPanel from "@/components/auction/TeamPanel";
import BidLog from "@/components/auction/BidLog";
import AuctionTimer from "@/components/auction/AuctionTimer";
import { useAuctionSounds } from "@/hooks/useAuctionSounds";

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
  const [actionInProgress, setActionInProgress] = useState(false);
  const { playBid, playSold, playCountdown, playStart } = useAuctionSounds();

  // Slot creation
  const [newSlotBase, setNewSlotBase] = useState("200");

  // Add player to slot
  const [newPlayerName, setNewPlayerName] = useState("");
  const [newPlayerCategory, setNewPlayerCategory] = useState("Batsman");
  const [newBattingHand, setNewBattingHand] = useState("Right");
  const [newBowlingType, setNewBowlingType] = useState("");
  const [newBowlingArm, setNewBowlingArm] = useState("");
  const [newIsWicketkeeper, setNewIsWicketkeeper] = useState(false);
  const [newPlayerRole, setNewPlayerRole] = useState("");

  // Budget editing
  const [editingBudget, setEditingBudget] = useState<string | null>(null);
  const [budgetValue, setBudgetValue] = useState("");

  // Timer
  const [timerActive, setTimerActive] = useState(false);
  const [timeLeft, setTimeLeft] = useState(15);

  // Refs for stable access in callbacks
  const roomRef = useRef<Room | null>(null);
  const bidsRef = useRef<Bid[]>([]);
  const teamsRef = useRef<Team[]>([]);
  const currentPlayerRef = useRef<Player | null>(null);

  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => { bidsRef.current = bids; }, [bids]);
  useEffect(() => { teamsRef.current = teams; }, [teams]);
  useEffect(() => { currentPlayerRef.current = currentPlayer; }, [currentPlayer]);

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
      if (cp && cp.status === "bidding") {
        setCurrentPlayer(cp);
        if (roomRes.data.timer_enabled) {
          const endAt = roomRes.data.timer_end_at ? new Date(roomRes.data.timer_end_at).getTime() : 0;
          const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
          if (remaining > 0) {
            setTimeLeft(remaining);
            setTimerActive(true);
          } else if (endAt > 0) {
            setTimeLeft(0);
            setTimerActive(false);
          }
        } else {
          setTimerActive(false);
        }
      } else {
        setCurrentPlayer(cp || null);
        setTimerActive(false);
      }
    } else {
      setCurrentPlayer(null);
      setTimerActive(false);
    }
  }, [roomId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Realtime subscriptions
  useEffect(() => {
    if (!roomId) return;
    const channel = supabase
      .channel(`admin-room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bids", filter: `room_id=eq.${roomId}` }, async () => {
        // Reset timer on new bid using ref for fresh room state
        const currentRoom = roomRef.current;
        if (currentRoom?.timer_enabled) {
          const duration = currentRoom.timer_duration || 15;
          const timerEndAt = new Date(Date.now() + duration * 1000).toISOString();
          await supabase.from("rooms").update({ timer_end_at: timerEndAt }).eq("id", roomId);
          setTimeLeft(duration);
          setTimerActive(true);
        }
        playBid();
        fetchData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${roomId}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => fetchData())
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
          setTimeout(() => handleTimerEnd(), 0);
          return 0;
        }
        if (t <= 4) playCountdown();
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [timerActive, playCountdown]);

  const handleTimerEnd = async () => {
    const cp = currentPlayerRef.current;
    const currentBids = bidsRef.current;
    const currentTeams = teamsRef.current;
    if (!cp || !roomId) return;

    const playerBids = currentBids.filter((b) => b.player_id === cp.id);
    if (playerBids.length > 0) {
      const highest = playerBids.reduce((max, b) => (b.amount > max.amount ? b : max), playerBids[0]);
      const team = currentTeams.find((t) => t.id === highest.team_id);

      await supabase.from("players").update({
        status: "sold",
        sold_to_team_id: highest.team_id,
        sold_price: highest.amount,
      }).eq("id", cp.id);

      if (team) {
        await supabase.from("teams").update({
          remaining_budget: team.remaining_budget - highest.amount,
        }).eq("id", team.id);
      }

      playSold();
      toast.success(`SOLD! ${cp.name} to ${team?.name} for ₹${highest.amount}L`);
    } else {
      await supabase.from("players").update({ status: "unsold" }).eq("id", cp.id);
      toast.info(`${cp.name} goes unsold`);
    }

    await supabase.from("rooms").update({ current_player_id: null, timer_end_at: null }).eq("id", roomId);
    setCurrentPlayer(null);
    setTimerActive(false);
    fetchData();
  };

  const handleAddSlotWithPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !newPlayerName) return;
    const { error } = await supabase.from("players").insert({
      room_id: roomId,
      name: newPlayerName,
      base_price: parseInt(newSlotBase) || 200,
      slot: activeSlot,
      category: newPlayerCategory,
      batting_hand: newBattingHand || "Right",
      bowling_type: newBowlingType || null,
      bowling_arm: newBowlingArm || null,
      is_wicketkeeper: newIsWicketkeeper,
      player_role: newPlayerRole || null,
    } as any);
    if (error) { toast.error(error.message); return; }
    toast.success("Player added to Slot " + activeSlot);
    setNewPlayerName("");
    setNewBowlingType("");
    setNewBowlingArm("");
    setNewIsWicketkeeper(false);
    setNewPlayerRole("");
    fetchData();
  };

  const handleCreateSlot = () => {
    const maxSlot = players.length > 0 ? Math.max(...players.map((p) => p.slot)) : 0;
    const nextSlot = maxSlot + 1;
    setActiveSlot(nextSlot);
    toast.success(`Slot ${nextSlot} created. Add players below.`);
  };

  const deletePlayer = async (playerId: string) => {
    await supabase.from("players").delete().eq("id", playerId);
    toast.success("Player removed");
    fetchData();
  };

  const startBidding = async (player: Player) => {
    if (!roomId || actionInProgress) return;
    setActionInProgress(true);
    try {
      const duration = room?.timer_duration || 15;
      const timerEndAt = room?.timer_enabled ? new Date(Date.now() + duration * 1000).toISOString() : null;
      await supabase.from("players").update({ status: "bidding" }).eq("id", player.id);
      playStart();
      await supabase.from("rooms").update({ current_player_id: player.id, status: "live", timer_end_at: timerEndAt }).eq("id", roomId);
      setCurrentPlayer({ ...player, status: "bidding" });
      if (room?.timer_enabled) {
        setTimeLeft(duration);
        setTimerActive(true);
      } else {
        setTimerActive(false);
      }
      fetchData();
    } finally {
      setActionInProgress(false);
    }
  };

  const updateAuctionSetting = async (field: string, value: any) => {
    if (!roomId) return;
    await supabase.from("rooms").update({ [field]: value } as any).eq("id", roomId);
    fetchData();
    toast.success("Setting updated");
  };

  const skipPlayer = async () => {
    if (!currentPlayer || !roomId || actionInProgress) return;
    setActionInProgress(true);
    try {
      await supabase.from("players").update({ status: "skipped" }).eq("id", currentPlayer.id);
      await supabase.from("rooms").update({ current_player_id: null, timer_end_at: null }).eq("id", roomId);
      setCurrentPlayer(null);
      setTimerActive(false);
      toast.info("Player skipped");
      fetchData();
    } finally {
      setActionInProgress(false);
    }
  };

  const sellNow = async () => {
    if (actionInProgress) return;
    setActionInProgress(true);
    try {
      setTimerActive(false);
      await handleTimerEnd();
    } finally {
      setActionInProgress(false);
    }
  };

  const reAuction = async (player: Player) => {
    if (actionInProgress) return;
    setActionInProgress(true);
    try {
      // Restore budget if player was sold
      if (player.status === "sold" && player.sold_to_team_id && player.sold_price) {
        const team = teams.find((t) => t.id === player.sold_to_team_id);
        if (team) {
          await supabase.from("teams").update({
            remaining_budget: team.remaining_budget + player.sold_price,
          }).eq("id", team.id);
        }
      }
      await supabase.from("players").update({ status: "unsold", sold_to_team_id: null, sold_price: null }).eq("id", player.id);
      await supabase.from("bids").delete().eq("player_id", player.id);
      toast.info(`${player.name} returned to pool`);
      fetchData();
    } finally {
      setActionInProgress(false);
    }
  };

  const updateTeamBudget = async (teamId: string, newBudget: number) => {
    const team = teams.find((t) => t.id === teamId);
    if (!team) return;
    const spent = team.budget - team.remaining_budget;
    const newRemaining = Math.max(0, newBudget - spent);
    await supabase.from("teams").update({ budget: newBudget, remaining_budget: newRemaining }).eq("id", teamId);
    toast.success("Budget updated");
    setEditingBudget(null);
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
  const soldPlayers = players.filter((p) => p.status === "sold");

  if (!room) return (
    <div className="min-h-screen stadium-gradient flex items-center justify-center text-muted-foreground">
      <div className="font-display text-primary text-glow-green tracking-widest animate-pulse">Loading...</div>
    </div>
  );

  return (
    <div className="min-h-screen stadium-gradient flex flex-col">
      {/* Header */}
      <header className="border-b border-border/50 px-4 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="font-display text-base font-bold text-neon-green tracking-wider truncate">{room.name}</h1>
          <button onClick={copyCode} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted text-xs font-display tracking-widest text-muted-foreground hover:text-foreground transition-colors shrink-0">
            <Copy className="w-3 h-3" />
            {room.code}
          </button>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
          <Users className="w-3.5 h-3.5" />
          {teams.length}
        </div>
      </header>

      <Tabs defaultValue="auction" className="flex-1 flex flex-col overflow-hidden">
        <TabsList className="shrink-0 mx-4 mt-3 bg-muted/50 border border-border/50">
          <TabsTrigger value="auction" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Gavel className="w-3.5 h-3.5" /> Auction
          </TabsTrigger>
          <TabsTrigger value="slots" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Settings className="w-3.5 h-3.5" /> Slots
          </TabsTrigger>
          <TabsTrigger value="teams" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Users className="w-3.5 h-3.5" /> Teams
          </TabsTrigger>
          <TabsTrigger value="results" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Trophy className="w-3.5 h-3.5" /> Results
          </TabsTrigger>
          <TabsTrigger value="settings" className="flex-1 gap-1.5 text-xs data-[state=active]:bg-primary/10 data-[state=active]:text-primary">
            <Settings className="w-3.5 h-3.5" /> Settings
          </TabsTrigger>
        </TabsList>

        {/* Auction Tab */}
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
                {room.timer_enabled && (
                  <AuctionTimer timeLeft={timeLeft} total={room.timer_duration} active={timerActive} />
                )}
              </div>

              <div className="flex items-center gap-5 mt-3">
                <div>
                  <p className="text-[10px] text-muted-foreground font-display tracking-wider">CURRENT BID</p>
                  <p className="text-2xl font-display font-bold text-secondary text-glow-gold tabular-nums">
                    ₹{highestBid ? highestBid.amount : currentPlayer.base_price}L
                  </p>
                </div>
                {highestBid && (
                  <div>
                    <p className="text-[10px] text-muted-foreground font-display tracking-wider">HIGHEST BIDDER</p>
                    <p className="text-base font-semibold text-neon-green">
                      {teams.find((t) => t.id === highestBid.team_id)?.name || "Unknown"}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex gap-2 mt-5 flex-wrap">
                <Button variant="destructive" size="sm" onClick={skipPlayer} disabled={actionInProgress}>
                  <SkipForward className="w-3.5 h-3.5 mr-1" /> Skip
                </Button>
                <Button variant="outline" size="sm" onClick={sellNow} disabled={actionInProgress}>
                  Sell Now
                </Button>
                {room.timer_enabled && (
                  <Button variant="outline" size="sm" onClick={() => setTimerActive(!timerActive)}>
                    {timerActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="scoreboard-border rounded-xl p-6 text-center">
              <p className="font-display text-sm text-muted-foreground tracking-wider">
                {room.status === "lobby" ? "SELECT A PLAYER TO START BIDDING" : "SELECT NEXT PLAYER"}
              </p>
            </div>
          )}

          {/* Slot selection & player cards */}
          <div>
            <div className="flex items-center gap-2 mb-3 flex-wrap">
              {slots.map((s) => (
                <button
                  key={s}
                  onClick={() => setActiveSlot(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-display tracking-wider transition-all ${
                    activeSlot === s
                      ? "bg-primary/10 text-primary border border-primary/30"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  SLOT {s}
                </button>
              ))}
              {slots.length === 0 && <p className="text-xs text-muted-foreground">No slots yet. Go to Slots tab to add players.</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {slotPlayers.map((player) => (
                <PlayerCard
                  key={player.id}
                  player={player}
                  team={player.sold_to_team_id ? teams.find((t) => t.id === player.sold_to_team_id) : undefined}
                  onStartBidding={() => startBidding(player)}
                  onReAuction={() => reAuction(player)}
                  isAdmin
                  disabled={!!currentPlayer || actionInProgress}
                />
              ))}
            </div>
          </div>

          {/* Bid Log */}
          <div>
            <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-3">BID LOG</h3>
            <BidLog bids={bids.slice(0, 15)} teams={teams} players={players} />
          </div>
        </TabsContent>

        {/* Slots Tab */}
        <TabsContent value="slots" className="flex-1 overflow-y-auto p-4 space-y-4 mt-0">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xs tracking-widest text-muted-foreground">MANAGE SLOTS</h3>
            <Button variant="neon" size="sm" onClick={handleCreateSlot} className="text-xs">
              <Plus className="w-3.5 h-3.5 mr-1" /> New Slot
            </Button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(slots.length > 0 ? slots : [activeSlot]).map((s) => (
              <button
                key={s}
                onClick={() => setActiveSlot(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-display tracking-wider transition-all ${
                  activeSlot === s
                    ? "bg-primary/10 text-primary border border-primary/30"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                SLOT {s} ({players.filter((p) => p.slot === s).length})
              </button>
            ))}
          </div>

          <form onSubmit={handleAddSlotWithPlayer} className="scoreboard-border rounded-xl p-4 space-y-3">
            <h4 className="font-display text-xs tracking-widest text-muted-foreground flex items-center gap-2">
              <Plus className="w-3.5 h-3.5" /> ADD PLAYER TO SLOT {activeSlot}
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-foreground/70">Player Name</Label>
                <Input value={newPlayerName} onChange={(e) => setNewPlayerName(e.target.value)} required className="bg-muted border-border mt-1 text-sm" placeholder="Virat K." />
              </div>
              <div>
                <Label className="text-xs text-foreground/70">Category</Label>
                <select value={newPlayerCategory} onChange={(e) => setNewPlayerCategory(e.target.value)} className="w-full h-9 mt-1 px-3 rounded-md bg-muted border border-border text-foreground text-sm">
                  <option>Batsman</option>
                  <option>Bowler</option>
                  <option>All-Rounder</option>
                  <option>Wicket-Keeper</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-foreground/70">Batting Hand</Label>
                <select value={newBattingHand} onChange={(e) => setNewBattingHand(e.target.value)} className="w-full h-9 mt-1 px-3 rounded-md bg-muted border border-border text-foreground text-sm">
                  <option value="Right">Right-handed</option>
                  <option value="Left">Left-handed</option>
                </select>
              </div>
              <div>
                <Label className="text-xs text-foreground/70">Player Role</Label>
                <select value={newPlayerRole} onChange={(e) => setNewPlayerRole(e.target.value)} className="w-full h-9 mt-1 px-3 rounded-md bg-muted border border-border text-foreground text-sm">
                  <option value="">— Select —</option>
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-rounder">All-rounder</option>
                  <option value="Wicketkeeper">Wicketkeeper</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-foreground/70">Bowling Type</Label>
                <select value={newBowlingType} onChange={(e) => setNewBowlingType(e.target.value)} className="w-full h-9 mt-1 px-3 rounded-md bg-muted border border-border text-foreground text-sm">
                  <option value="">— None —</option>
                  <option value="Fast">Fast</option>
                  <option value="Medium">Medium Pacer</option>
                  <option value="Spin">Spin</option>
                </select>
              </div>
              <div>
                <Label className="text-xs text-foreground/70">Bowling Arm</Label>
                <select value={newBowlingArm} onChange={(e) => setNewBowlingArm(e.target.value)} className="w-full h-9 mt-1 px-3 rounded-md bg-muted border border-border text-foreground text-sm">
                  <option value="">— None —</option>
                  <option value="Right">Right-arm</option>
                  <option value="Left">Left-arm</option>
                </select>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <Switch checked={newIsWicketkeeper} onCheckedChange={setNewIsWicketkeeper} />
                <Label className="text-xs text-foreground/70">Wicketkeeper</Label>
              </div>
              <div className="ml-auto">
                <Label className="text-xs text-foreground/70">Base Price (₹L)</Label>
                <Input value={newSlotBase} onChange={(e) => setNewSlotBase(e.target.value)} type="number" min="1" className="bg-muted border-border mt-1 text-sm w-28" />
              </div>
            </div>
            <Button type="submit" variant="neon" size="sm" className="text-xs">Add Player</Button>
          </form>

          <div className="space-y-2">
            {slotPlayers.map((p) => (
              <div key={p.id} className="scoreboard-border rounded-lg p-3 flex items-center justify-between">
                <div>
                  <span className="text-sm font-medium text-foreground">{p.name}</span>
                  <span className="text-xs text-muted-foreground ml-2">{p.category}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-display text-secondary tabular-nums">₹{p.base_price}L</span>
                  {p.status === "unsold" && (
                    <Button variant="ghost" size="sm" onClick={() => deletePlayer(p.id)} className="h-7 w-7 p-0 text-destructive/60 hover:text-destructive">
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {slotPlayers.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No players in this slot yet</p>
            )}
          </div>
        </TabsContent>

        {/* Teams Tab */}
        <TabsContent value="teams" className="flex-1 overflow-y-auto p-4 space-y-3 mt-0">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground">TEAMS ({teams.length})</h3>
          {teams.map((team) => (
            <div key={team.id} className="space-y-2">
              <TeamPanel team={team} players={players.filter((p) => p.sold_to_team_id === team.id)} />
              <div className="flex items-center gap-2 px-1">
                {editingBudget === team.id ? (
                  <>
                    <Input
                      type="number"
                      value={budgetValue}
                      onChange={(e) => setBudgetValue(e.target.value)}
                      className="bg-muted border-border text-sm h-8 w-32"
                      placeholder="New budget"
                    />
                    <Button size="sm" variant="neon" className="h-8 text-xs" onClick={() => updateTeamBudget(team.id, parseInt(budgetValue))}>
                      Save
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setEditingBudget(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs text-muted-foreground"
                    onClick={() => { setEditingBudget(team.id); setBudgetValue(String(team.budget)); }}
                  >
                    Edit Budget
                  </Button>
                )}
              </div>
            </div>
          ))}
          {teams.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No teams have joined yet. Share the room code!</p>}
        </TabsContent>

        {/* Results Tab */}
        <TabsContent value="results" className="flex-1 overflow-y-auto p-4 mt-0">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground mb-3">AUCTION RESULTS</h3>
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
                        <td className="p-3 text-foreground/80">{team?.logo_emoji} {team?.name}</td>
                        <td className="p-3 text-right font-display font-bold text-secondary tabular-nums">₹{p.sold_price}L</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="font-display text-xs tracking-widest text-muted-foreground mt-6 mb-3">TEAM SUMMARY</h3>
          <div className="space-y-2">
            {teams.map((team) => {
              const teamPlayers = players.filter((p) => p.sold_to_team_id === team.id);
              const spent = team.budget - team.remaining_budget;
              return (
                <div key={team.id} className="scoreboard-border rounded-lg p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{team.logo_emoji}</span>
                    <div>
                      <p className="text-sm font-medium text-foreground">{team.name}</p>
                      <p className="text-xs text-muted-foreground">{teamPlayers.length} players</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-display font-bold text-secondary tabular-nums">₹{spent}L spent</p>
                    <p className="text-xs text-muted-foreground">₹{team.remaining_budget}L left</p>
                  </div>
                </div>
              );
            })}
          </div>
        </TabsContent>

        {/* Settings Tab */}
        <TabsContent value="settings" className="flex-1 overflow-y-auto p-4 space-y-6 mt-0">
          <h3 className="font-display text-xs tracking-widest text-muted-foreground">AUCTION SETTINGS</h3>

          <div className="scoreboard-border rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 mb-1">
              <Timer className="w-4 h-4 text-primary" />
              <h4 className="font-display text-sm font-semibold text-foreground tracking-wider">TIMER CONTROL</h4>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">Enable Timer</p>
                <p className="text-xs text-muted-foreground">Auto-sell when timer expires</p>
              </div>
              <Switch
                checked={room.timer_enabled}
                onCheckedChange={(checked) => updateAuctionSetting("timer_enabled", checked)}
              />
            </div>
            {room.timer_enabled && (
              <div>
                <Label className="text-xs text-foreground/70">Timer Duration (seconds)</Label>
                <Input
                  type="number"
                  min="5"
                  max="120"
                  defaultValue={room.timer_duration}
                  onBlur={(e) => {
                    const val = parseInt(e.target.value) || 15;
                    if (val !== room.timer_duration) updateAuctionSetting("timer_duration", val);
                  }}
                  className="bg-muted border-border mt-1 text-sm w-32"
                />
              </div>
            )}
          </div>

          <div className="scoreboard-border rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 mb-1">
              <Gavel className="w-4 h-4 text-primary" />
              <h4 className="font-display text-sm font-semibold text-foreground tracking-wider">AUCTION MODE</h4>
            </div>
            <div className="grid gap-3">
              <button
                onClick={() => updateAuctionSetting("auction_mode", "online")}
                className={`text-left p-4 rounded-lg border transition-all ${
                  room.auction_mode !== "physical"
                    ? "border-primary/50 bg-primary/10"
                    : "border-border/50 bg-muted/30 hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Wifi className="w-4 h-4 text-primary" />
                  <span className="text-sm font-semibold text-foreground">Online Mode</span>
                </div>
                <p className="text-xs text-muted-foreground">Team owners bid in real-time using bid buttons</p>
              </button>
              <button
                onClick={() => updateAuctionSetting("auction_mode", "physical")}
                className={`text-left p-4 rounded-lg border transition-all ${
                  room.auction_mode === "physical"
                    ? "border-primary/50 bg-primary/10"
                    : "border-border/50 bg-muted/30 hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Hand className="w-4 h-4 text-secondary" />
                  <span className="text-sm font-semibold text-foreground">Physical Mode</span>
                </div>
                <p className="text-xs text-muted-foreground">In-person bidding — team owners enter final bid manually via custom input only</p>
              </button>
            </div>
          </div>

          <div className="scoreboard-border rounded-xl p-5 space-y-3">
            <h4 className="font-display text-sm font-semibold text-foreground tracking-wider">BID INCREMENT</h4>
            <div>
              <Label className="text-xs text-foreground/70">Increment Amount (₹L)</Label>
              <Input
                type="number"
                min="1"
                defaultValue={room.bid_increment}
                onBlur={(e) => {
                  const val = parseInt(e.target.value) || 200;
                  if (val !== room.bid_increment) updateAuctionSetting("bid_increment", val);
                }}
                className="bg-muted border-border mt-1 text-sm w-32"
              />
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

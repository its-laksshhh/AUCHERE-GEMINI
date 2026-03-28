import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Plus, ArrowRight } from "lucide-react";

function generateCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [roomName, setRoomName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [teamName, setTeamName] = useState("");
  const [teamEmoji, setTeamEmoji] = useState("🏏");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreating(true);
    try {
      const code = generateCode();
      const { data, error } = await supabase
        .from("rooms")
        .insert({ name: roomName, code, admin_id: user.id })
        .select()
        .single();
      if (error) throw error;
      toast.success(`Room created! Code: ${code}`);
      navigate(`/room/${data.id}/admin`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setJoining(true);
    try {
      const { data: room, error: roomErr } = await supabase
        .from("rooms")
        .select()
        .eq("code", joinCode.toUpperCase())
        .single();
      if (roomErr || !room) throw new Error("Room not found. Check the code and try again.");

      // Check if already joined
      const { data: existing } = await supabase
        .from("teams")
        .select()
        .eq("room_id", room.id)
        .eq("user_id", user.id)
        .maybeSingle();

      if (!existing) {
        const { error: teamErr } = await supabase
          .from("teams")
          .insert({
            room_id: room.id,
            user_id: user.id,
            name: teamName || "My Team",
            logo_emoji: teamEmoji,
          });
        if (teamErr) throw teamErr;
      }

      navigate(`/room/${room.id}`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setJoining(false);
    }
  };

  const emojis = ["🏏", "🦁", "🐯", "👑", "⚡", "🔥", "💎", "🦅"];

  return (
    <div className="min-h-screen stadium-gradient">
      <header className="border-b border-border/50 px-6 py-5 text-center">
        <h1 className="font-display text-2xl font-bold text-neon-green tracking-wider text-glow-green">
          CRICKET AUCTION
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Create or join a live auction room</p>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <div className="grid md:grid-cols-2 gap-6">
          {/* Create Room */}
          <form
            onSubmit={handleCreateRoom}
            className="scoreboard-border rounded-xl p-6 space-y-4 animate-fade-in-up"
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <Plus className="w-4 h-4 text-primary" />
              </div>
              <h3 className="font-display text-sm font-semibold tracking-widest text-primary">
                CREATE ROOM
              </h3>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80 text-sm">Your Name</Label>
              <Input
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="Auctioneer name"
                required
                className="bg-muted border-border"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80 text-sm">Room Name</Label>
              <Input
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="IPL Auction 2026"
                required
                className="bg-muted border-border"
              />
            </div>
            <Button type="submit" variant="neon" className="w-full" disabled={creating}>
              {creating ? "Creating..." : "CREATE AUCTION"}
            </Button>
          </form>

          {/* Join Room */}
          <form
            onSubmit={handleJoinRoom}
            className="scoreboard-border rounded-xl p-6 space-y-4 animate-fade-in-up"
            style={{ animationDelay: "100ms" }}
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 rounded-lg bg-secondary/10 flex items-center justify-center">
                <ArrowRight className="w-4 h-4 text-secondary" />
              </div>
              <h3 className="font-display text-sm font-semibold tracking-widest text-secondary">
                JOIN ROOM
              </h3>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80 text-sm">Room Code</Label>
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="ABC123"
                required
                maxLength={6}
                className="bg-muted border-border uppercase font-display tracking-widest text-center text-lg"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80 text-sm">Team Name</Label>
              <Input
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Chennai Warriors"
                required
                className="bg-muted border-border"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80 text-sm">Team Logo</Label>
              <div className="flex gap-2 flex-wrap">
                {emojis.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setTeamEmoji(e)}
                    className={`w-10 h-10 rounded-lg text-xl flex items-center justify-center transition-all ${
                      teamEmoji === e
                        ? "bg-primary/20 border border-primary/40 scale-110"
                        : "bg-muted hover:bg-muted/80"
                    }`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
            <Button type="submit" variant="secondary" className="w-full" disabled={joining}>
              {joining ? "Joining..." : "JOIN AUCTION"}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}

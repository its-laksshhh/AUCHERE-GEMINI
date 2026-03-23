import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { LogOut, Plus, ArrowRight } from "lucide-react";

function generateCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

export default function Dashboard() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [roomName, setRoomName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [teamName, setTeamName] = useState("");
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
      if (roomErr || !room) throw new Error("Room not found");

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
          .insert({ room_id: room.id, user_id: user.id, name: teamName || "My Team" });
        if (teamErr) throw teamErr;
      }

      navigate(`/room/${room.id}`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen stadium-gradient">
      <header className="border-b border-border/50 px-6 py-4 flex items-center justify-between">
        <h1 className="font-display text-xl font-bold text-neon-green tracking-wider">
          CRICKET AUCTION
        </h1>
        <Button variant="ghost" size="sm" onClick={signOut}>
          <LogOut className="w-4 h-4 mr-2" /> Sign Out
        </Button>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-12 space-y-8">
        <div className="text-center animate-fade-in-up">
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">
            WELCOME TO THE AUCTION
          </h2>
          <p className="text-muted-foreground mt-2">Create or join an auction room</p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Create Room */}
          <form
            onSubmit={handleCreateRoom}
            className="scoreboard-border rounded-xl p-6 space-y-4 animate-fade-in-up"
            style={{ animationDelay: "100ms" }}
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
              <Label className="text-foreground/80">Room Name</Label>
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
            style={{ animationDelay: "200ms" }}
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
              <Label className="text-foreground/80">Room Code</Label>
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="ABC123"
                required
                maxLength={6}
                className="bg-muted border-border uppercase font-display tracking-widest text-center"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80">Team Name</Label>
              <Input
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Chennai Warriors"
                required
                className="bg-muted border-border"
              />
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

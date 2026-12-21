import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase, supabaseProjectRef } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Plus, ArrowRight } from "lucide-react";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join("");
}

function normalizeRoomCode(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [roomName, setRoomName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [joinCode, setJoinCode] = useState(() => normalizeRoomCode(searchParams.get("join") ?? ""));
  const [teamName, setTeamName] = useState("");
  const [teamEmoji, setTeamEmoji] = useState("🏏");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    const paramCode = normalizeRoomCode(searchParams.get("join") ?? "");
    if (paramCode) setJoinCode(paramCode);
  }, [searchParams]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreating(true);
    try {
      const code = generateCode();
      const { data, error } = await supabase
        .from("rooms")
        .insert({
          name: roomName.trim(),
          code,
          admin_id: user.id,
          auction_mode: "host",
          timer_enabled: false,
        })
        .select()
        .single();
      if (error) throw error;
      toast.success(`Room created! Code: ${code}`);
      navigate(`/room/${data.id}/admin`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create room.");
    } finally {
      setCreating(false);
    }
  };

  const ensureFreshSession = async (forceRenew: boolean) => {
    if (!forceRenew) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) return sessionData.session.user;
    } else {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshed.session) return refreshed.session.user;
      await supabase.auth.signOut({ scope: "local" });
    }

    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr || !anonData.user) {
      throw new Error(anonErr?.message || "Unable to connect your session. Please refresh and try again.");
    }
    return anonData.user;
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    setJoining(true);
    try {
      const normalizedCode = normalizeRoomCode(joinCode);
      if (normalizedCode.length < 6) {
        throw new Error("Enter the full 6-character room code.");
      }

      let activeUser = await ensureFreshSession(false);

      let { data: room, error: roomErr } = await supabase
        .from("rooms")
        .select()
        .ilike("code", normalizedCode)
        .maybeSingle();

      // If RLS silently returned 0 rows (stale/invalid JWT) or auth failed, renew session and retry once
      if (!room) {
        try {
          activeUser = await ensureFreshSession(true);
          const retry = await supabase
            .from("rooms")
            .select()
            .ilike("code", normalizedCode)
            .maybeSingle();
          room = retry.data;
          roomErr = retry.error;
        } catch {
          // Keep original lookup result/error if session renewal fails
        }
      }

      if (roomErr) {
        throw new Error(`Could not look up room: ${roomErr.message}`);
      }
      if (!room) {
        throw new Error(
          `Room "${normalizedCode}" not found on database "${supabaseProjectRef}". Double-check the code (0 vs O, 1 vs I) and make sure both devices are opening the same app URL.`
        );
      }

      // Check if already joined
      const { data: existing } = await supabase
        .from("teams")
        .select()
        .eq("room_id", room.id)
        .eq("user_id", activeUser.id)
        .maybeSingle();

      if (!existing) {
        const { error: teamErr } = await supabase
          .from("teams")
          .insert({
            room_id: room.id,
            user_id: activeUser.id,
            name: teamName || "My Team",
            logo_emoji: teamEmoji,
          });
        if (teamErr && teamErr.code !== "23505") throw teamErr;
      }

      navigate(`/room/${room.id}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to join room.";
      setJoinError(message);
      toast.error(message);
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
                onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                placeholder="ABC234"
                required
                className="bg-muted border-border uppercase font-mono font-semibold tracking-widest text-center text-lg"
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
            {joinError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive leading-relaxed">
                {joinError}
              </div>
            )}
            <Button type="submit" variant="secondary" className="w-full" disabled={joining}>
              {joining ? "Joining..." : "JOIN AUCTION"}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}

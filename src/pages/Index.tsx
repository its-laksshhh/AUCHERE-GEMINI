import { useAuth } from "@/contexts/AuthContext";
import Dashboard from "@/pages/Dashboard";

export default function Index() {
  const { loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center">
        <div className="font-display text-primary text-glow-green tracking-widest animate-pulse text-lg">
          CRICKET AUCTION
        </div>
      </div>
    );
  }

  return <Dashboard />;
}

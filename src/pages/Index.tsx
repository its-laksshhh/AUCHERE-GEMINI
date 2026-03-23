import { useAuth } from "@/contexts/AuthContext";
import AuthPage from "@/pages/AuthPage";
import Dashboard from "@/pages/Dashboard";

export default function Index() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center">
        <div className="font-display text-primary text-glow-green tracking-widest animate-pulse">LOADING...</div>
      </div>
    );
  }

  return user ? <Dashboard /> : <AuthPage />;
}

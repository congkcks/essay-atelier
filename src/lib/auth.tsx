import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type UserProfile } from "./api";

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  refetchUser: () => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      try {
        return await apiFetch<{ user: UserProfile | null }>("/api/auth/me");
      } catch {
        return { user: null };
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  const clearClientSession = async () => {
    queryClient.setQueryData(["auth", "me"], { user: null });
    await queryClient.invalidateQueries();
  };

  const logout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors when clearing session
    }
    await clearClientSession();
  };

  const logoutAll = async () => {
    try {
      await apiFetch("/api/auth/logout-all", { method: "POST" });
    } catch {
      // Ignore
    }
    await clearClientSession();
  };

  return (
    <AuthContext.Provider
      value={{
        user: data?.user ?? null,
        isLoading,
        refetchUser: async () => {
          await refetch();
        },
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

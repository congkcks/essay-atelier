import { mark, useCommit } from "@/lib/auth-trace";
import { useEffect, createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, loadSessionProfile, type UserProfile } from "./api";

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
  useCommit("provider");
  useEffect(() => () => mark("provider.unmount"), []);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      try {
        mark("provider.check");
        return await loadSessionProfile();
      } catch {
        return { user: null };
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (!isLoading) mark(data?.user ? "provider.user" : "provider.anonymous", 0);
  }, [data, isLoading]);
  const clearClientSession = async () => {
    await queryClient.cancelQueries({ queryKey: ["auth", "me"] });
    queryClient.setQueryData(["auth", "me"], { user: null });
    queryClient.removeQueries({
      predicate: ({ queryKey: [group, key] }) =>
        group === "auth"
          ? key === "sessions"
          : !(
              group === "topics" &&
              ["cards", "meta", "preview", "home", "samples"].includes(String(key))
            ),
    });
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

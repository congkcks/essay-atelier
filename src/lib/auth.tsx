import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type UserProfile } from "./api";

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  refetchUser: () => Promise<void>;
  logout: () => Promise<void>;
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

  const logout = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    queryClient.setQueryData(["auth", "me"], { user: null });
    await queryClient.invalidateQueries();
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

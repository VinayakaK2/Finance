"use client";

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import {
  ApiClientError,
  apiRequest,
  registerSessionExpiredListener,
  setCsrfToken,
} from "@/lib/api-client";
import type {
  AuthSessionResponse,
  BusinessSettingsDTO,
  UserDTO,
} from "@/lib/api-types";
import { SessionExpiredDialog } from "@/components/layout/SessionExpiredDialog";

interface ToastMessage {
  id: string;
  text: string;
  tone: "ok" | "info";
}

interface AppContextValue {
  user: UserDTO | null;
  businessDate: string | null;
  settings: BusinessSettingsDTO | null;
  isLoadingAuth: boolean;
  isSessionExpired: boolean;
  setAuthenticatedSession: (session: AuthSessionResponse) => void;
  refreshSession: () => Promise<AuthSessionResponse | null>;
  logout: () => Promise<void>;
  notify: (text: string, tone?: "ok" | "info") => void;
  announcePolite: (text: string) => void;
  announceAssertive: (text: string) => void;
  openNewLoanModal: (preselectedPerson?: {
    id: number;
    name_kn: string;
    extra_name: string | null;
  } | null) => void;
  closeNewLoanModal: () => void;
  newLoanModalState: {
    open: boolean;
    preselectedPerson: {
      id: number;
      name_kn: string;
      extra_name: string | null;
    } | null;
  };
}

const AppContext = React.createContext<AppContextValue | null>(null);

export function useAppContext(): AppContextValue {
  const ctx = React.useContext(AppContext);
  if (!ctx) {
    throw new Error("useAppContext must be used inside <AppProviders>");
  }
  return ctx;
}

function AppContextProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [user, setUser] = React.useState<UserDTO | null>(null);
  const [businessDate, setBusinessDate] = React.useState<string | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = React.useState(true);
  const [isSessionExpired, setIsSessionExpired] = React.useState(false);
  const [toasts, setToasts] = React.useState<ToastMessage[]>([]);
  const [politeText, setPoliteText] = React.useState("");
  const [assertiveText, setAssertiveText] = React.useState("");
  const [newLoanModalState, setNewLoanModalState] = React.useState<{
    open: boolean;
    preselectedPerson: {
      id: number;
      name_kn: string;
      extra_name: string | null;
    } | null;
  }>({ open: false, preselectedPerson: null });

  const userRef = React.useRef<UserDTO | null>(null);
  React.useEffect(() => {
    userRef.current = user;
  }, [user]);

  const setAuthenticatedSession = React.useCallback((session: AuthSessionResponse) => {
    setCsrfToken(session.csrf_token);
    setUser(session.user);
    if (session.business_date) {
      setBusinessDate(session.business_date);
    }
    setIsSessionExpired(false);
    setIsLoadingAuth(false);
  }, []);

  const refreshSession = React.useCallback(async (): Promise<AuthSessionResponse | null> => {
    try {
      const session = await apiRequest<AuthSessionResponse>("/auth/me", {
        suppressSessionExpiredEvent: true,
      });
      setAuthenticatedSession(session);
      return session;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        if (userRef.current !== null) {
          // Mid-session expiry: keep UI mounted so Daily Collection drafts survive!
          setIsSessionExpired(true);
        } else {
          setUser(null);
          setCsrfToken(null);
        }
      }
      setIsLoadingAuth(false);
      return null;
    }
  }, [setAuthenticatedSession]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = await apiRequest<AuthSessionResponse>("/auth/me", {
          suppressSessionExpiredEvent: true,
        });
        if (!active) return;
        setAuthenticatedSession(session);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          if (userRef.current !== null) {
            setIsSessionExpired(true);
          } else {
            setUser(null);
            setCsrfToken(null);
          }
        }
        setIsLoadingAuth(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [setAuthenticatedSession]);

  React.useEffect(() => {
    registerSessionExpiredListener(() => {
      if (userRef.current !== null) {
        setIsSessionExpired(true);
      }
    });
    return () => registerSessionExpiredListener(null);
  }, []);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiRequest<BusinessSettingsDTO>("/settings"),
    enabled: user !== null && !user.must_change_password && !isSessionExpired,
    staleTime: 60_000,
  });

  const logout = React.useCallback(async () => {
    try {
      await apiRequest("/auth/logout", {
        method: "POST",
        suppressSessionExpiredEvent: true,
      });
    } catch {
      // Clear local state regardless of network failure
    } finally {
      setCsrfToken(null);
      setUser(null);
      setBusinessDate(null);
      setIsSessionExpired(false);
      queryClient.clear();
    }
  }, [queryClient]);

  const announcePolite = React.useCallback((text: string) => {
    setPoliteText("");
    requestAnimationFrame(() => setPoliteText(text));
  }, []);

  const announceAssertive = React.useCallback((text: string) => {
    setAssertiveText("");
    requestAnimationFrame(() => setAssertiveText(text));
  }, []);

  const notify = React.useCallback(
    (text: string, tone: "ok" | "info" = "ok") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      announcePolite(text);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    [announcePolite]
  );

  const openNewLoanModal = React.useCallback(
    (
      preselectedPerson?: {
        id: number;
        name_kn: string;
        extra_name: string | null;
      } | null
    ) => {
      setNewLoanModalState({
        open: true,
        preselectedPerson: preselectedPerson ?? null,
      });
    },
    []
  );

  const closeNewLoanModal = React.useCallback(() => {
    setNewLoanModalState({ open: false, preselectedPerson: null });
  }, []);

  const value = React.useMemo<AppContextValue>(
    () => ({
      user,
      businessDate,
      settings: settingsQuery.data ?? null,
      isLoadingAuth,
      isSessionExpired,
      setAuthenticatedSession,
      refreshSession,
      logout,
      notify,
      announcePolite,
      announceAssertive,
      openNewLoanModal,
      closeNewLoanModal,
      newLoanModalState,
    }),
    [
      user,
      businessDate,
      settingsQuery.data,
      isLoadingAuth,
      isSessionExpired,
      setAuthenticatedSession,
      refreshSession,
      logout,
      notify,
      announcePolite,
      announceAssertive,
      openNewLoanModal,
      closeNewLoanModal,
      newLoanModalState,
    ]
  );

  return (
    <AppContext.Provider value={value}>
      {children}

      {/* Centralized single live regions */}
      <div role="status" aria-live="polite" className="visually-hidden">
        {politeText}
      </div>
      <div role="alert" aria-live="assertive" className="visually-hidden">
        {assertiveText}
      </div>

      {/* Transient success toasts */}
      {toasts.length > 0 ? (
        <div
          className="pointer-events-none fixed bottom-5 right-5 z-[60] flex max-w-sm flex-col gap-2.5"
          aria-live="off"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto animate-toast-in flex items-center gap-2.5 rounded-xl border border-[#1e293b] bg-[#0f172a] px-4 py-3 text-sm font-medium text-white shadow-[var(--shadow-modal)]"
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="flex-1 leading-snug">{toast.text}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Blocking in-place Session Expired re-auth modal keeping React state alive! */}
      <SessionExpiredDialog
        open={isSessionExpired}
        defaultUsername={user?.username ?? ""}
        onReauthenticated={(session) => {
          setAuthenticatedSession(session);
          notify("Session restored. Your unsaved edits are still intact.");
        }}
        onSignOut={() => {
          void logout().then(() => {
            router.replace("/login");
          });
        }}
      />
    </AppContext.Provider>
  );
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) => {
              if (error instanceof ApiClientError && error.status >= 400 && error.status < 500) {
                return false;
              }
              return failureCount < 1;
            },
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AppContextProvider>{children}</AppContextProvider>
    </QueryClientProvider>
  );
}

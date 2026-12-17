import { Profile, AuthSession, RegisterFormData } from "@/types/auth";

const STORAGE_KEY = "codebits_auth_session";

export function normalizePhone(phoneStr: string): string {
  return phoneStr.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
}

export function getSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getCurrentUser(): Profile | null {
  const session = getSession();
  return session ? session.user : null;
}

export function setSession(user: Profile, remember = true): AuthSession {
  const duration = remember ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000; // 30 days vs 1 day
  const session: AuthSession = {
    user,
    sessionId: `cb_sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    expiresAt: Date.now() + duration,
  };

  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    window.dispatchEvent(new CustomEvent("codebits-auth-change", { detail: session }));
  }

  return session;
}

export function clearSession(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent("codebits-auth-change", { detail: null }));
  }
}

export interface AuthResult {
  success: boolean;
  user?: Profile;
  error?: string;
}

// -------------------------------------------------------------
// LIVE MONGODB ATLAS API METHODS (With offline fallback)
// -------------------------------------------------------------
export async function loginWithApi(
  identifier: string,
  password: string,
  rememberSession = true
): Promise<AuthResult> {
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password, rememberSession }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || "Authentication failed." };
    }
    if (data.user) {
      setSession(data.user, rememberSession);
    }
    return { success: true, user: data.user };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unable to reach authentication server. Please check your connection.";
    return { success: false, error: message };
  }
}

export async function registerWithApi(
  formData: RegisterFormData
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || "Registration failed." };
    }
    if (data.user) {
      setSession(data.user, true);
    }
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    return { success: false, error: message };
  }
}

export async function logoutUserApi(): Promise<void> {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch {
    // Ignore network error during logout
  }
  clearSession();
}

export async function fetchCurrentAuthUser(): Promise<Profile | null> {
  try {
    const res = await fetch("/api/auth/me");
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.user) {
        setSession(data.user, true);
        return data.user;
      }
    } else if (res.status === 401) {
      clearSession();
      return null;
    }
  } catch {
    // Network offline error: fall back to cached session
  }
  return getCurrentUser();
}

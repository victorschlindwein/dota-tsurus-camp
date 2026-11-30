import type { UserRole } from "@/types/domain";

/**
 * Validates that a redirect target is a safe relative path starting with `/`
 * (never `//`, `/\`, protocol-relative, or external URLs).
 */
export function sanitizeRelativeRedirectPath(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return null;
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed) || trimmed.includes("\\")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, "https://tsurus.invalid");
    if (parsed.origin !== "https://tsurus.invalid") {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/**
 * Resolves the post-login destination for a given role, honoring safe `?redirect=` paths
 * while avoiding redirecting non-admins to `/admin*` or looping back to `/login`.
 */
export function resolvePostLoginDestination(
  role: UserRole,
  rawRedirect?: string | null,
): string {
  const safeRedirect = sanitizeRelativeRedirectPath(rawRedirect);
  const defaultDest = role === "ADMIN" ? "/admin" : "/portal";

  if (!safeRedirect) {
    return defaultDest;
  }

  if (
    safeRedirect === "/login" ||
    safeRedirect.startsWith("/login?") ||
    safeRedirect === "/admin/login" ||
    safeRedirect.startsWith("/admin/login?")
  ) {
    return defaultDest;
  }

  if (
    role !== "ADMIN" &&
    (safeRedirect === "/admin" || safeRedirect.startsWith("/admin/"))
  ) {
    return "/portal";
  }

  return safeRedirect;
}

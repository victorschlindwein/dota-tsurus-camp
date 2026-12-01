import "server-only";

import {
  resolveAndFetchSteamProfile as resolveAndFetchSteamProfileCore,
  SteamServiceError,
  type SteamProfileResult,
  type SteamResolverDeps,
  type SteamServiceErrorCode,
} from "@/features/steam/steam-resolver";

export {
  SteamServiceError,
  type SteamProfileResult,
  type SteamResolverDeps,
  type SteamServiceErrorCode,
};

/**
 * Server-only wrapper around the Steam/OpenDota profile resolver.
 */
export async function resolveAndFetchSteamProfile(
  input: string,
  deps?: SteamResolverDeps,
): Promise<SteamProfileResult> {
  return resolveAndFetchSteamProfileCore(input, deps);
}

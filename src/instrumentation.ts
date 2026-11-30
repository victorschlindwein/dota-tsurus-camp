export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { draftWatchdog } = await import("@/server/realtime/draft-watchdog");
    await draftWatchdog.recoverActiveDrafts();
  }
}

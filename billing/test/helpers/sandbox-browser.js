// Live Sandbox runs can be operated in the official hosted Checkout and simulator.
export function sandboxBrowserOptions(live, headed) {
  return { headless: !(live && headed) };
}

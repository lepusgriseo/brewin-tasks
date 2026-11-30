/**
 * Runs async work from a callback that expects nothing back: a DOM event, a button, a menu item, a
 * dialog's onSubmit. The work starts at once, so anything before its first await (preventDefault,
 * say) still happens in the event; a failure is reported here instead of becoming an unhandled
 * rejection.
 */
export function runAsync(work: () => Promise<unknown>): void {
  work().catch((e: unknown) => console.error("Brewin Planner:", e));
}

/** A place of work that stays as it was left while whoever sits at it goes away and comes back. */
export interface Desk<Host, Tool> {
  /** Whether this visitor may sit down at it as it stands: the same connection, and still the same rights. */
  fits(host: Host): boolean;
  sit(host: Host): Tool;
  close(): void;
}

/** Building the desk takes seconds, sitting down again does not. A desk that no longer fits is closed before another one is built. */
export function keepDesk<Host, Tool>(make: (host: Host) => Promise<Desk<Host, Tool>>): (host: Host) => Promise<Tool> {
  let desk: Desk<Host, Tool> | null = null;
  return async host => {
    if (desk && !desk.fits(host)) { const old = desk; desk = null; old.close(); }
    desk ??= await make(host);
    return desk.sit(host);
  };
}

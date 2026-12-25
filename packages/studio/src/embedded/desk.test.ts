import { describe, expect, it, vi } from 'vitest';
import { keepDesk } from './desk.js';

function office() {
  const closed = vi.fn(), make = vi.fn(async (host: { world: string }) => ({ fits: (next: { world: string }) => next.world === host.world, sit: (next: { world: string }) => `${host.world} for ${next.world}`, close: () => closed(host.world) }));
  return { open: keepDesk(make), make, closed };
}
describe('the desk between two visits', () => {
  it('is built once and found again as it was left', async () => {
    const { open, make, closed } = office();
    expect(await open({ world: 'a' })).toBe('a for a'); await open({ world: 'a' }); await open({ world: 'a' });
    expect(make).toHaveBeenCalledOnce(); expect(closed).not.toHaveBeenCalled();
  });
  it('is closed before another one is built when the connection or the rights are others', async () => {
    const { open, make, closed } = office(); await open({ world: 'a' });
    expect(await open({ world: 'b' })).toBe('b for b'); expect(closed).toHaveBeenCalledExactlyOnceWith('a'); expect(make).toHaveBeenCalledTimes(2);
  });
  it('is tried again after it could not be built', async () => {
    const { open, make } = office(); make.mockRejectedValueOnce(new Error('not_connected'));
    await expect(open({ world: 'a' })).rejects.toThrow('not_connected'); expect(await open({ world: 'a' })).toBe('a for a');
  });
});

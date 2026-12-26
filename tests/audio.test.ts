import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('sound setting', () => {
  it('loads and still mutes when the browser blocks site data', async () => {
    const blocked = () => { throw new Error('SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    const { isMuted, setMuted } = await import('../src/audio');
    expect(isMuted()).toBe(false);
    setMuted(true);
    expect(isMuted()).toBe(true);
  });
});

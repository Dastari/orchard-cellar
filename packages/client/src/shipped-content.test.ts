import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { shippedContent } from '../shipped-content.js';

describe('the content of a build', () => {
  it('is checked by the build, which writes its hash for the browser', async () => {
    const { config } = shippedContent() as unknown as { config: () => Promise<unknown> };
    expect(await config()).toEqual({ define: { __SHIPPED_CONTENT_HASH__: JSON.stringify(bootstrapContentRegistry().contentHash) } });
  });
});

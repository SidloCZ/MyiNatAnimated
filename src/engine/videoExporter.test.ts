import { describe, it, expect, vi } from 'vitest';
import { waitForEncoderQueue, QueuedEncoderLike } from './videoExporter';

describe('videoExporter queue backpressure', () => {
  it('resolves immediately when encodeQueueSize is below maxQueueSize or encoder is closed', async () => {
    await expect(
      waitForEncoderQueue({ encodeQueueSize: 2, state: 'configured' }, 6)
    ).resolves.toBeUndefined();

    await expect(
      waitForEncoderQueue({ encodeQueueSize: 10, state: 'closed' }, 6)
    ).resolves.toBeUndefined();
  });

  it('waits until dequeue reduces encodeQueueSize below maxQueueSize', async () => {
    let queueSize = 8;
    const listeners = new Set<() => void>();

    const mockEncoder: QueuedEncoderLike = {
      get encodeQueueSize() {
        return queueSize;
      },
      state: 'configured',
      addEventListener: vi.fn((_type, fn) => {
        listeners.add(fn);
      }),
      removeEventListener: vi.fn((_type, fn) => {
        listeners.delete(fn);
      }),
    };

    let resolved = false;
    const waitPromise = waitForEncoderQueue(mockEncoder, 6, 1000).then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(listeners.size).toBe(1);

    // Still >= 6 -> stays pending
    queueSize = 6;
    listeners.forEach((fn) => fn());
    await Promise.resolve();
    expect(resolved).toBe(false);

    // Drops below 6 -> resolves and cleans up listener
    queueSize = 4;
    listeners.forEach((fn) => fn());
    await waitPromise;
    expect(resolved).toBe(true);
    expect(listeners.size).toBe(0);
  });
});

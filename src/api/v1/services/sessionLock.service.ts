/**
 * In-memory per-session mutex / promise queue to serialize APDU operations
 * on the same jCardSim session and prevent HTTP 409 SESSION_BUSY errors.
 */
class SessionLockManager {
  private readonly queues = new Map<string, Promise<unknown>>();

  async runExclusive<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();

    let releaseCurrent!: () => void;
    const currentDone = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });

    const tail = previous.then(() => currentDone);
    this.queues.set(sessionId, tail);

    await previous;
    try {
      return await task();
    } finally {
      releaseCurrent();
      if (this.queues.get(sessionId) === tail) {
        this.queues.delete(sessionId);
      }
    }
  }
}

export const sessionLock = new SessionLockManager();

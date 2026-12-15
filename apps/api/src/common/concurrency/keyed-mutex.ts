/**
 * Runs async jobs one at a time per key (jobs with different keys run in parallel). Used to queue writes that all
 * touch the same hot documents (a branch's invoice counter, its batches, its ledger), so they wait their turn
 * instead of colliding in the database and being retried over and over.
 */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const before = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => (release = resolve));
    const tail = before.then(() => mine);
    this.tails.set(key, tail);
    await before;
    try {
      return await job();
    } finally {
      release();
      // Nobody queued behind this job: forget the key so the map does not grow.
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}

export type Revision = number | null;
type Snapshot = Record<string, unknown>;
export type SaveJob = { save: Snapshot; baseRevision: Revision; generation: number };
type SyncError = { status?: number; code?: string; revision?: Revision };
export const retryableSaveError = (error: SyncError) => error.code === 'network' || error.code === 'timeout'
  || (error.status !== undefined && error.status >= 500);

/** Pure one-in-flight/latest-pending queue. Caller supplies clocks, storage and transport. */
export class SaveSync {
  revision: Revision = null;
  known = false;
  pending: Snapshot | null = null;
  inFlight: SaveJob | null = null;
  status: 'ready' | 'saving' | 'saved' | 'offline' | 'conflict' | 'blocked' = 'blocked';
  conflictRevision: Revision = null;
  retryAt = 0;
  failures = 0;
  generation = 0;

  reset(revision: Revision) {
    this.generation++;
    this.revision = revision;
    this.known = true;
    this.pending = this.inFlight = null;
    this.status = 'ready';
    this.failures = this.retryAt = 0;
  }
  block() {
    this.generation++;
    this.known = false;
    this.pending = this.inFlight = null;
    this.status = 'blocked';
  }
  enqueue(save: Snapshot) { this.pending = save; }
  begin(now: number): SaveJob | null {
    if (!this.known || this.inFlight || !this.pending || this.status === 'conflict' || this.status === 'blocked' || now < this.retryAt) return null;
    const job = { save: this.pending, baseRevision: this.revision, generation: this.generation };
    this.pending = null;
    this.inFlight = job;
    this.status = 'saving';
    return job;
  }
  succeed(job: SaveJob, revision: number) {
    if (this.inFlight !== job || job.generation !== this.generation) return false;
    this.inFlight = null;
    this.revision = revision;
    this.failures = this.retryAt = 0;
    this.status = this.pending ? 'ready' : 'saved';
    return true;
  }
  fail(job: SaveJob, error: SyncError, now: number) {
    if (this.inFlight !== job || job.generation !== this.generation) return false;
    this.inFlight = null;
    this.pending ??= job.save;
    if (error.status === 409) {
      this.conflictRevision = error.revision ?? null;
      this.status = 'conflict';
    } else if (retryableSaveError(error)) {
      this.status = 'offline';
      this.retryAt = now + Math.min(30000, 1000 * 2 ** Math.min(this.failures++, 5));
    } else {
      // Expired session, invalid/too-new data or bad response: explicit recovery only.
      this.status = 'blocked';
    }
    return true;
  }
  overwrite() {
    if (this.status !== 'conflict') return false;
    this.revision = this.conflictRevision;
    this.retryAt = this.failures = 0;
    this.status = 'ready';
    return true;
  }
}

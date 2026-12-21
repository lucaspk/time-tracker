import { pendingBatches, acknowledgeBatch } from './storage.js';

/** Serial, replay-safe absolute document writes. Never acknowledge an in-flight newer batch. */
const uploads = new Map();
export function drainOutbox(key, commit) {
  if (uploads.has(key)) return uploads.get(key);
  const upload = (async () => {
    for (;;) {
      const [batch] = await pendingBatches(key);
      if (!batch) return;
      await commit(batch.changes);
      await acknowledgeBatch(key, batch.seq);
    }
  })().finally(() => uploads.delete(key));
  uploads.set(key, upload);
  return upload;
}

import { cellResult, farResult, type WildsCellJob, type WildsFarJob } from './wilds-ground.js';

self.onmessage = (event: MessageEvent<WildsCellJob | WildsFarJob>) => {
  const job = event.data;
  if (job.kind === 'far') {
    const r = farResult(job);
    self.postMessage(r, { transfer: [r.positions.buffer, r.normals.buffer, r.colors.buffer, r.indices.buffer] });
    return;
  }
  const r = cellResult(job);
  const transfer: Transferable[] = [r.heights.buffer, r.positions.buffer, r.normals.buffer, r.uv.buffer, r.colors.buffer, r.indices.buffer];
  if (r.water) transfer.push(r.water.positions.buffer, r.water.indices.buffer);
  self.postMessage(r, { transfer });
};

import { cellResult, farResult, type WildsCellJob, type WildsFarJob } from './wilds-ground.js';
import { countryResult, type CountryJob } from './wilds-country-job.js';
import { homeProxy, homeProxyTransfer, ignisPlans, ignisPlansTransfer, type HomeProxyJob, type IgnisPlansJob, type IgnisProxyJob } from './wilds-home-job.js';

self.onmessage = (event: MessageEvent<WildsCellJob | WildsFarJob | CountryJob | HomeProxyJob | IgnisProxyJob | IgnisPlansJob>) => {
  const job = event.data;
  if (job.kind === 'ignis-plans') {
    const r = ignisPlans();
    self.postMessage(r, { transfer: ignisPlansTransfer(r) });
    return;
  }
  if (job.kind === 'home' || job.kind === 'ignis') {
    const r = homeProxy(job);
    self.postMessage(r, { transfer: homeProxyTransfer(r) });
    return;
  }
  if (job.kind === 'country' || job.kind === 'country-far') {
    self.postMessage(countryResult(job));
    return;
  }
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

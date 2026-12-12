import { COUNTRY_CELL, COUNTRY_FAR_CELL, countryCell, countryStands, hamlets, waystonesIn,
  type CountryCell, type CountryStand, type Hamlet, type Waystone } from '../../../shared/src/world/atlas/country.js';

/** A near cell of the open country: its growth and boulders, the waystones in it and the hamlets whose green is in it. */
export interface CountryNearJob { kind: 'country'; ix: number; iz: number }
export interface CountryNearResult extends CountryCell { kind: 'country'; ix: number; iz: number; waystones: Waystone[]; hamlets: Hamlet[] }
/** A far cell: its woods as stands. */
export interface CountryFarJob { kind: 'country-far'; mx: number; mz: number }
export interface CountryFarResult { kind: 'country-far'; mx: number; mz: number; stands: CountryStand[] }
export type CountryJob = CountryNearJob | CountryFarJob;
export type CountryResult = CountryNearResult | CountryFarResult;

/** Works one job out; run in the open world's worker so the walker never waits on it. */
export function countryResult(job: CountryJob): CountryResult {
  if (job.kind === 'country-far') return { kind: 'country-far', mx: job.mx, mz: job.mz, stands: countryStands(job.mx, job.mz) };
  const x0 = job.ix * COUNTRY_CELL, z0 = job.iz * COUNTRY_CELL, x1 = x0 + COUNTRY_CELL, z1 = z0 + COUNTRY_CELL;
  return {
    kind: 'country', ix: job.ix, iz: job.iz, ...countryCell(job.ix, job.iz),
    waystones: waystonesIn(x0, z0, x1, z1),
    hamlets: hamlets().filter(h => h.x >= x0 && h.x < x1 && h.z >= z0 && h.z < z1),
  };
}

export { COUNTRY_CELL, COUNTRY_FAR_CELL };

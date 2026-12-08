/**
 * Map pins of IGNIS's settlements, nation-global metres. Sindr and Cinderpit are surveyed pads; the other
 * heights are nominal and each precinct takes its floor from the land under it. `dx`/`dz` move the built
 * precinct off its pin: Crown Lake's pin is the lake, so its buildings stand on the east bank.
 */
export const SETTLEMENTS = [
  { name: 'Sindr', x: 7000, z: 9000, height: 380, radius: 220, dx: 0, dz: 0 },
  { name: 'East Border Fort', x: 2000, z: 9000, height: 250, radius: 110, dx: 160, dz: 0 },
  { name: 'Pinewatch', x: 4500, z: 5500, height: 680, radius: 100, dx: 0, dz: 0 },
  { name: 'Crown Lake', x: 8000, z: 4000, height: 820, radius: 100, dx: 560, dz: 0, lakeside: true },
  { name: 'Cinderpit', x: 10500, z: 7000, height: 740, radius: 180, dx: 0, dz: 0 },
  { name: 'Terrace village', x: 9000, z: 11000, height: 260, radius: 120, dx: 200, dz: -200 },
  { name: 'Salt Quay', x: 14350, z: 15000, height: 8, radius: 80, dx: -220, dz: 0 },
  { name: 'March station', x: 8400, z: 14500, height: 210, radius: 100, dx: 0, dz: 0 },
] as const;
/** A precinct's level floor reaches at least this far from its centre; a fort's yard needs more. */
export const precinctRadius = (pin: typeof SETTLEMENTS[number]): number => Math.max(pin.radius, pin.name === 'East Border Fort' ? 150 : 110);
type Pin = typeof SETTLEMENTS[number];
/**
 * A precinct's level floor and the bank round it. The floor is the average land under the precinct, so cut and
 * fill balance; an authored plan states its own floor; a lakeside floor stands just above the lake so landings
 * meet it. The bank widens with the height it has to take up. `land` is the ground before precincts; only
 * points within the floor's radius are read, which no sight valley reaches.
 */
export function precinctFloor(pin: Pin, land: (x: number, z: number) => number, planFloor: number | undefined, lake: number): { height: number; shoulder: number } {
  if (pin.name === 'Cinderpit') return { height: pin.height, shoulder: 70 };
  const x = pin.x + pin.dx, z = pin.z + pin.dz, radius = precinctRadius(pin);
  let height = planFloor ?? 0;
  if (planFloor === undefined) {
    let sum = land(x, z);
    for (let i = 0; i < 12; i++) sum += land(x + Math.cos(i * Math.PI / 6) * radius * 0.6, z + Math.sin(i * Math.PI / 6) * radius * 0.6);
    height = 'lakeside' in pin ? lake + 1.5 : Math.max(3, Math.round(sum / 13));
  }
  let lean = 0;
  for (let i = 0; i < 12; i++) lean = Math.max(lean, Math.abs(land(x + Math.cos(i * Math.PI / 6) * radius, z + Math.sin(i * Math.PI / 6) * radius) - height));
  return { height, shoulder: Math.min(300, Math.max(70, lean * 3)) };
}

/** The wild isles' sites by name, written by scripts/isle-places.ts from atlas/isle-sites.ts; do not edit by hand. */
export interface IslePlace { id: string; name: string; kind: 'camp' | 'watch' | 'wreck'; x: number; z: number }

export const ISLE_PLACES: readonly IslePlace[] = [
  { id: 'isle:cinder_skerry:camp', name: "Deserters' Camp, Cinder Skerry", kind: 'camp', x: 14270, z: -16290 },
  { id: 'isle:cinder_skerry:watch', name: "The Burnt Watch, Cinder Skerry", kind: 'watch', x: 14640, z: -16470 },
  { id: 'isle:cinder_skerry:wreck', name: "The Wreck, Cinder Skerry", kind: 'wreck', x: 14098, z: -13976 },
  { id: 'isle:gullstone:camp', name: "Deserters' Camp, Gullstone", kind: 'camp', x: 13290, z: -19400 },
  { id: 'isle:gullstone:watch', name: "The Burnt Watch, Gullstone", kind: 'watch', x: 13220, z: -19940 },
  { id: 'isle:ash_holm:camp', name: "Deserters' Camp, Ash Holm", kind: 'camp', x: 18300, z: -15520 },
  { id: 'isle:steam_isle:camp', name: "Deserters' Camp, The Steam Isle", kind: 'camp', x: 14480, z: 16140 },
  { id: 'isle:steam_isle:watch', name: "The Burnt Watch, The Steam Isle", kind: 'watch', x: 14840, z: 16430 },
  { id: 'isle:steam_isle:wreck', name: "The Wreck, The Steam Isle", kind: 'wreck', x: 16811, z: 15294 },
  { id: 'isle:kelp_holm:camp', name: "Deserters' Camp, Kelp Holm", kind: 'camp', x: 10780, z: 19890 },
  { id: 'isle:kelp_holm:watch', name: "The Burnt Watch, Kelp Holm", kind: 'watch', x: 10830, z: 19540 },
  { id: 'isle:salt_skerry:camp', name: "Deserters' Camp, Salt Skerry", kind: 'camp', x: 19430, z: 13050 },
  { id: 'isle:silt_isle:camp', name: "Deserters' Camp, The Silt Isle", kind: 'camp', x: -14370, z: 15540 },
  { id: 'isle:silt_isle:watch', name: "The Burnt Watch, The Silt Isle", kind: 'watch', x: -14360, z: 14940 },
  { id: 'isle:silt_isle:wreck', name: "The Wreck, The Silt Isle", kind: 'wreck', x: -14037, z: 17004 },
  { id: 'isle:reed_holm:camp', name: "Deserters' Camp, Reed Holm", kind: 'camp', x: -11460, z: 19430 },
  { id: 'isle:reed_holm:watch', name: "The Burnt Watch, Reed Holm", kind: 'watch', x: -10980, z: 19400 },
  { id: 'isle:gale_isle:camp', name: "Deserters' Camp, The Gale Isle", kind: 'camp', x: -14390, z: -15550 },
  { id: 'isle:gale_isle:watch', name: "The Burnt Watch, The Gale Isle", kind: 'watch', x: -13580, z: -14800 },
  { id: 'isle:gale_isle:wreck', name: "The Wreck, The Gale Isle", kind: 'wreck', x: -16656, z: -16474 },
  { id: 'isle:kite_skerry:camp', name: "Deserters' Camp, Kite Skerry", kind: 'camp', x: -12110, z: -18920 },
  { id: 'isle:kite_skerry:watch', name: "The Burnt Watch, Kite Skerry", kind: 'watch', x: -11950, z: -19260 },
];

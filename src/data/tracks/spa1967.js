// Francorbois: the 14 km road circuit in the Ardennes as raced in June 1967, clockwise, start line on the hill down
// from La Source. Unlike Silverwood it is not a curvature program: the centreline, heights, terrain, woods and houses
// come from survey data (spa1967.data.js, built by tools/spa/). Distances s are metres past the 1967 start line.
import * as D from './spa1967.data.js';
import line from './spa1967.line.js';
export default {
  id: 'spa1967',
  name: 'Francorbois',
  subtitle: 'Ardennes road circuit · 1967',
  country: 'BE', scenery: 'ardennes',
  survey: D, line,
  length: D.L,
  width: 10.0,            // public road, resurfaced and eased for racing
  crown: 0.012, bankMax: 0.055, bankK: 13,   // roads cambered into the bends, up to 5.5 %
  weather: { airTemp: 21, trackTemp: 29, pressure: 966, humidity: 0.5, windDir: 2.6, windSpeed: 2.5, cloud: 0.3 },   // 18 June 1967: dry and sunny, ~400 m up
  sun: { elevation: 58, azimuth: 200 },
  corners: [
    { name: 'Eau Rouge', s0: 376, s1: 528, angle: 54, radius: 104 },
    { name: 'Raidillon', s0: 538, s1: 612, angle: -26, radius: 109 },
    { name: 'Kemmel', s0: 830, s1: 948, angle: 15, radius: 338 },
    { name: 'Les Combes', s0: 1930, s1: 2100, angle: -81, radius: 100 },
    { name: 'Haut de la Côte', s0: 2489, s1: 2633, angle: -26, radius: 230 },
    { name: 'Burnenville', s0: 3327, s1: 4110, angle: 119, radius: 300 },
    { name: 'Malmedy', s0: 4366, s1: 4538, angle: 31, radius: 240 },
    { name: 'Masta', s0: 6452, s1: 6604, angle: -23, radius: 289 },
    { name: 'Masta exit', s0: 6646, s1: 6764, angle: 21, radius: 232, quiet: true },
    { name: 'Holowell', s0: 7934, s1: 8134, angle: 39, radius: 216 },
    { name: 'Stavelot', s0: 8268, s1: 8574, angle: 86, radius: 140 },
    { name: 'La Carrière', s0: 10000, s1: 10170, angle: 30, radius: 235 },
    { name: 'La Carrière 2', s0: 10524, s1: 10732, angle: 39, radius: 225, quiet: true },
    { name: 'Blanchimont', s0: 12168, s1: 12386, angle: -38, radius: 267 },
    { name: 'Blanchimont exit', s0: 12492, s1: 12650, angle: -46, radius: 130, quiet: true },
    { name: 'La Source', s0: 13653, s1: 13721, angle: 151, radius: 13 },
  ],
  sectors: [{ after: 'Malmedy', extra: 200 }, { after: 'Stavelot', extra: 400 }],
  boundary: 13,           // nominal; the real roadside varies (survey BL / BR)
  pitSide: 1, pitT: 13.5, pitDepth: 7,
  pitBefore: 95, pitAfter: 175,
  // long-legged final drives, as every team fitted here: about 190 mph at the red line
  gearing: { lotus49: { final: 3.2 }, ferrari312: { final: 3.72 }, bt24: { final: 2.95 } },
  walls: [[336.5, 353.5, 2.9, 0.4, 0.95]],   // Eau Rouge bridge
  grid: '323',
  flag: 'be',
};

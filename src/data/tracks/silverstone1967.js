// Silverstone Grand Prix circuit, 1952–1974 configuration (as raced in the 1967 British GP).
// 2.927 miles / 4.711 km, run clockwise around the WWII airfield perimeter road.
// The layout is described as a curvature program (straights and constant-radius arcs with
// clothoid transitions) and closed numerically by the track builder. Positive angle = right hand.
export default {
  id: 'silverstone1967',
  name: 'Silverstone',
  subtitle: 'Grand Prix Circuit · 1967',
  country: 'GB',
  length: 4711,
  width: 15.0,           // airfield perimeter road, ~50 ft
  crown: 0.012,          // road crown (fall from centre to edge, m per m)
  transition: 28,        // clothoid length into/out of each arc (m)
  // Ambient conditions — British Grand Prix, 15 July 1967 (dry, warm, broken cloud)
  weather: { airTemp: 22, trackTemp: 31, pressure: 1006, humidity: 0.55, windDir: 4.0, windSpeed: 3.5, cloud: 0.45 },
  sun: { elevation: 52, azimuth: 205 },
  // Closure solver adjusts these straights (by index) so the loop closes at the stated length.
  adjustable: [8, 10, 12, 14],
  segments: [
    { len: 210 },                                   // 0  start line -> Copse (pits on the left)
    { name: 'Copse', angle: 78, radius: 205 },      // 1
    { len: 160 },                                   // 2
    { name: 'Maggotts', angle: -22, radius: 520 },  // 3  fast left kink
    { len: 140 },                                   // 4
    { name: 'Becketts', angle: 104, radius: 80 },   // 5  slowest corner
    { len: 70 },                                    // 6
    { name: 'Chapel', angle: -36, radius: 270 },    // 7  left onto Hangar Straight
    { len: 1040 },                                  // 8  Hangar Straight
    { name: 'Stowe', angle: 86, radius: 215 },      // 9
    { len: 560 },                                   // 10
    { name: 'Club', angle: 78, radius: 165 },        // 11
    { len: 300 },                                   // 12
    { name: 'Abbey', angle: 26, radius: 520 },      // 13 flat-out right kink
    { len: 600 },                                   // 14 down to Woodcote
    { name: 'Woodcote', angle: 46, radius: 300 },   // 15 very fast right in front of the stands
    { len: 190 },                                   // 16 Woodcote exit -> start line
  ],
  sectors: [{ after: 'Becketts', extra: 80 }, { after: 'Club', extra: 60 }],
  // Elevation program: Silverstone is a plateau with only a few metres of relief.
  elevation: [ { amp: 2.2, phase: 0.3 }, { amp: 0.8, phase: 1.1 }, { amp: 0.12, phase: 2.0 } ],
  // Where the run-off ends and earth banks / fences begin (distance from centreline, m)
  boundary: 32,
  pitSide: -1,
  pitBefore: 175, pitAfter: 95, // pit row extent around the start line (m) // pits on the left of the start/finish straight
};

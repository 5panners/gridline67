// Season catalogue: the game is set in the 1960s (3-litre formula, cross-ply tyres, no wings). An era bundles
// its events, cars and AI training data.
import silverstone1967 from './tracks/silverstone1967.js';
import spa1967 from './tracks/spa1967.js';
import lotus49 from './cars/lotus49.js';
import lotus49trim from './ai/silverstone1967_lotus49.js';
import spaTrim from './ai/spa1967_lotus49.js';
import ferrari312 from './cars/ferrari312.js';
import bt24 from './cars/bt24.js';
export const CARS = { lotus49, ferrari312, bt24 };

export const ERAS = [
  { id: '1960s', label: '1960s', blurb: '3-litre formula · cross-ply tyres · no wings', available: true, events: [
    { id: 'gb1967', name: 'British Grand Prix', date: '15 July 1967', track: silverstone1967, car: lotus49, cars: [lotus49, ferrari312, bt24], aiTrim: lotus49trim,
      // bots: driver ability from back marker to front runner; how much of the car they use; and racecraft (see sim/ai.js)
      skill: [0.91, 0.995], ai: { gripUse: 0.87, driveUse: 0.72, brakeUse: 0.78, speedLook: 0.2, craft: { path: true, queue: true, stop: true, plan: true, open: true, openLen: 2300, merge: 520 } },
      laps: 80, place: 'Silverwood', facts: '4.711 km · clockwise · 8 corners · lap record ~1:27', crowd: '120,000 ',
      lede: 'The 2.927-mile airfield circuit, flat-out from Woodcote to Copse, with 120,000 people on the banks. ' },
    { id: 'be1967', name: 'Belgian Grand Prix', date: '18 June 1967', track: spa1967, car: lotus49, cars: [lotus49, ferrari312, bt24], aiTrim: spaTrim,
      ai: { brakeUse: 0.75, speedLook: 0.2, driveUse: 0.85, gripUse: 0.92 }, gripMax: 0.95,
      laps: 28, place: 'Francorbois', facts: '14.0 km · clockwise · 175 m high to low · 1967 pole 3:28',
      lede: 'Fourteen kilometres of public road over the Ardennes hills: down to the stream, up through the spruces and flat out between the farmhouses at nearly 190 mph. ' },
  ] },
];

// 1967 grid colours for the opposition (all running the same physics model in this slice)
export const RIVALS = [
  { name: 'G. Hartwell', livery: { body: '#0d4f2b', stripe: '#f2c12e', number: '6', helmet: '#c8102e', wheels: '#c9c2a6' } },
  { name: 'D. Morrow', car: 'bt24', livery: { body: '#103824', stripe: '#ba9a58', number: '3', helmet: '#222', wheels: '#9a9a9a' } },
  { name: 'L. Brandt', car: 'ferrari312', livery: { body: '#c41510', stripe: '#b3120e', number: '8', helmet: '#f0f0f0', wheels: '#b8b8b8' } },
  { name: 'P. Sorel', livery: { body: '#1d2f6b', stripe: '#f4f4f4', number: '9', helmet: '#f2c12e', wheels: '#aaaaaa' } },
  { name: 'J. Kincaid', car: 'bt24', livery: { body: '#103824', stripe: '#ba9a58', number: '1', helmet: '#1d2f6b', wheels: '#9c9c9c' } },
  { name: 'C. Ferrante', car: 'ferrari312', livery: { body: '#c41510', stripe: '#b3120e', number: '20', helmet: '#e8e2cf', wheels: '#c0c0c0' } },
  { name: 'B. Lacroix', livery: { body: '#f0ede4', stripe: '#c8102e', number: '12', helmet: '#c8102e', wheels: '#d0d0d0' } },
  { name: 'R. Whitlock', livery: { body: '#26452f', stripe: '#ffffff', number: '11', helmet: '#e8b33a', wheels: '#a5a5a5' } },
  { name: 'H. Vogel', livery: { body: '#c0c4c8', stripe: '#c0c4c8', number: '15', helmet: '#333', wheels: '#888' } },
  { name: 'T. Ashby', livery: { body: '#2f2f33', stripe: '#c8a030', number: '14', helmet: '#7a2020', wheels: '#9c9c9c' } },
  { name: 'M. Quayle', livery: { body: '#1a3a26', stripe: '#f2c12e', number: '7', helmet: '#f4f4f4', wheels: '#c9c2a6' } },
  { name: 'S. Delorme', livery: { body: '#2a5ba8', stripe: '#ffffff', number: '22', helmet: '#e2e2e2', wheels: '#b0b0b0' } },
  { name: 'A. Benedetti', car: 'ferrari312', livery: { body: '#c41510', stripe: '#f4f4f4', number: '21', helmet: '#2a5ba8', wheels: '#c0c0c0' } },
  { name: 'K. Lindqvist', livery: { body: '#f2f2ea', stripe: '#1d2f6b', number: '16', helmet: '#1d2f6b', wheels: '#9c9c9c' } },
  { name: 'E. Prothero', livery: { body: '#3b2d4f', stripe: '#e8b33a', number: '18', helmet: '#e8b33a', wheels: '#a5a5a5' } },
  { name: 'N. Farrant', car: 'bt24', livery: { body: '#103824', stripe: '#ba9a58', number: '4', helmet: '#222', wheels: '#9a9a9a' } },
  { name: 'W. Ostrander', livery: { body: '#d8c79a', stripe: '#5a2d14', number: '19', helmet: '#5a2d14', wheels: '#b8b8b8' } },
  { name: 'F. Moreau', livery: { body: '#1f3f8a', stripe: '#1f3f8a', number: '5', helmet: '#c8102e', wheels: '#aaaaaa' } },
  { name: 'I. Gallagher', livery: { body: '#0f4a2a', stripe: '#f4f4f4', number: '17', helmet: '#0f8f4a', wheels: '#c9c2a6' } },
  { name: 'R. Tessier', livery: { body: '#6b6f74', stripe: '#c8102e', number: '10', helmet: '#f2c12e', wheels: '#888' } },
];

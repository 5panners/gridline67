// Season catalogue. Each era plugs in its own car/track data; the physics core is era-agnostic
// (wings, ground effect, turbo boost, hybrid ERS and DRS hook in via aero/engine definitions).
import silverstone1967 from './tracks/silverstone1967.js';
import lotus49 from './cars/lotus49.js';
import lotus49trim from './ai/silverstone1967_lotus49.js';
import ferrari312 from './cars/ferrari312.js';
export const CARS = { lotus49, ferrari312 };

export const ERAS = [
  { id: '1960s', label: '1960s', blurb: '3-litre formula · cross-ply tyres · no wings', available: true, events: [{ id: 'gb1967', name: 'British Grand Prix', date: '15 July 1967', track: silverstone1967, car: lotus49, cars: [lotus49, ferrari312], aiTrim: lotus49trim }] },
  { id: '1970s', label: '1970s', blurb: 'Wings, slicks & ground effect', available: false },
  { id: '1980s', label: '1980s', blurb: 'The turbo era', available: false },
  { id: '1990s', label: '1990s', blurb: 'Active suspension & V10s', available: false },
  { id: '2000s', label: '2000s', blurb: 'V10 peak · grooved tyres', available: false },
  { id: '2010s', label: '2010s', blurb: 'KERS, DRS & hybrid V6', available: false },
  { id: '2020s', label: '2020s–2026', blurb: 'Ground effect returns · 2026 active aero', available: false },
];

// 1967 grid colours for the opposition (all running the same physics model in this slice)
export const RIVALS = [
  { name: 'G. Hartwell', livery: { body: '#0d4f2b', stripe: '#f2c12e', number: '6', helmet: '#c8102e', wheels: '#c9c2a6' } },
  { name: 'D. Morrow', livery: { body: '#1e4d2b', stripe: '#d9a321', number: '1', helmet: '#222', wheels: '#9a9a9a' } },
  { name: 'L. Brandt', car: 'ferrari312', livery: { body: '#c41510', stripe: '#b3120e', number: '8', helmet: '#f0f0f0', wheels: '#b8b8b8' } },
  { name: 'P. Sorel', livery: { body: '#1d2f6b', stripe: '#f4f4f4', number: '9', helmet: '#f2c12e', wheels: '#aaaaaa' } },
  { name: 'J. Kincaid', livery: { body: '#23432e', stripe: '#e07a1f', number: '3', helmet: '#1d2f6b', wheels: '#9c9c9c' } },
  { name: 'C. Ferrante', car: 'ferrari312', livery: { body: '#c41510', stripe: '#b3120e', number: '20', helmet: '#e8e2cf', wheels: '#c0c0c0' } },
  { name: 'B. Lacroix', livery: { body: '#f0ede4', stripe: '#c8102e', number: '12', helmet: '#c8102e', wheels: '#d0d0d0' } },
  { name: 'R. Whitlock', livery: { body: '#26452f', stripe: '#ffffff', number: '11', helmet: '#e8b33a', wheels: '#a5a5a5' } },
  { name: 'H. Vogel', livery: { body: '#c0c4c8', stripe: '#c0c4c8', number: '15', helmet: '#333', wheels: '#888' } },
  { name: 'T. Ashby', livery: { body: '#2f2f33', stripe: '#c8a030', number: '14', helmet: '#7a2020', wheels: '#9c9c9c' } },
  { name: 'M. Quayle', livery: { body: '#1a3a26', stripe: '#f2c12e', number: '7', helmet: '#f4f4f4', wheels: '#c9c2a6' } },
  { name: 'S. Delorme', livery: { body: '#2a5ba8', stripe: '#ffffff', number: '2', helmet: '#e2e2e2', wheels: '#b0b0b0' } },
  { name: 'A. Benedetti', car: 'ferrari312', livery: { body: '#c41510', stripe: '#f4f4f4', number: '21', helmet: '#2a5ba8', wheels: '#c0c0c0' } },
  { name: 'K. Lindqvist', livery: { body: '#f2f2ea', stripe: '#1d2f6b', number: '16', helmet: '#1d2f6b', wheels: '#9c9c9c' } },
  { name: 'E. Prothero', livery: { body: '#3b2d4f', stripe: '#e8b33a', number: '18', helmet: '#e8b33a', wheels: '#a5a5a5' } },
  { name: 'N. Farrant', livery: { body: '#173d25', stripe: '#c8102e', number: '4', helmet: '#222', wheels: '#9a9a9a' } },
  { name: 'W. Ostrander', livery: { body: '#d8c79a', stripe: '#5a2d14', number: '19', helmet: '#5a2d14', wheels: '#b8b8b8' } },
  { name: 'F. Moreau', livery: { body: '#1f3f8a', stripe: '#1f3f8a', number: '5', helmet: '#c8102e', wheels: '#aaaaaa' } },
  { name: 'I. Gallagher', livery: { body: '#0f4a2a', stripe: '#f4f4f4', number: '17', helmet: '#0f8f4a', wheels: '#c9c2a6' } },
  { name: 'R. Tessier', livery: { body: '#6b6f74', stripe: '#c8102e', number: '10', helmet: '#f2c12e', wheels: '#888' } },
];

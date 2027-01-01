/**
 * Switches read from the page address, for trying things out:
 *
 *   ?map=flat|river  board layout (river by default)
 *   ?skirmish        start with armies already in contact
 *   ?nopost          switch post-processing off
 *   ?eski            the earlier square board and its look, kept for comparison
 */
const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);

export const MAP_TYPE: 'flat' | 'river' = params.get('map') === 'flat' ? 'flat' : 'river';
export const SKIRMISH = params.has('skirmish');
/** The hex map with its own scene and HUD, in src/hex: the game itself. */
export const HEX = !params.has('eski');
export const POST_FX = !params.has('nopost');

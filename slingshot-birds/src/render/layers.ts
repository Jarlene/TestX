/**
 * Render-layer draw order definition.
 *
 * Layers are ordered from bottom to top as specified by the design document
 * (§9.2): clear, background, ground, decorations, slingshot, blocks, pigs,
 * birds, particles, trajectory, debug.
 */

export type RenderLayer =
  | 'clear'
  | 'background'
  | 'ground'
  | 'decorations'
  | 'slingshot'
  | 'blocks'
  | 'pigs'
  | 'birds'
  | 'particles'
  | 'trajectory'
  | 'debug';

export const LAYER_ORDER: readonly RenderLayer[] = [
  'clear',
  'background',
  'ground',
  'decorations',
  'slingshot',
  'blocks',
  'pigs',
  'birds',
  'particles',
  'trajectory',
  'debug',
];

export const LAYER_INDEX: Readonly<Record<RenderLayer, number>> = {
  clear: 0,
  background: 1,
  ground: 2,
  decorations: 3,
  slingshot: 4,
  blocks: 5,
  pigs: 6,
  birds: 7,
  particles: 8,
  trajectory: 9,
  debug: 10,
};

export type LayerHandlers = Partial<Record<RenderLayer, () => void>>;

/**
 * Runs the registered handlers in LAYER_ORDER (bottom to top), skipping
 * layers without a handler, and returns the executed layers in order.
 */
export function runLayers(handlers: LayerHandlers): readonly RenderLayer[] {
  const executed: RenderLayer[] = [];
  for (const layer of LAYER_ORDER) {
    const handler = handlers[layer];
    if (handler) {
      handler();
      executed.push(layer);
    }
  }
  return executed;
}

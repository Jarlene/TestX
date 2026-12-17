/**
 * Entity and state visual painters.
 *
 * Painters receive a 2D context already in CSS-pixel space (the DPR transform
 * is applied by the renderer). They convert world positions with
 * worldToScreenCss and draw via save/translate/rotate/scale/restore. Painters
 * only read snapshots and never mutate them.
 */

import { WORLD_HEIGHT, WORLD_WIDTH } from '../core/constants';
import { rotateBoundingBox } from '../core/geometry';
import type {
  BirdState,
  BirdTypeId,
  BlockMaterialId,
  BlockState,
  PigState,
  PigTypeId,
  Vec2,
} from '../core/types';
import { runLayers } from './layers';
import type { LayerHandlers } from './layers';
import {
  BIRD_STYLES,
  BLOCK_STYLES,
  COLORS,
  DAMAGED_MARKER,
  PIG_STYLES,
  resolveParticleColor,
} from './theme';
import type { BlockPattern } from './theme';
import { screenRotationRad, worldToScreenCss } from './viewportTransform';
import type { ViewportTransform } from './viewportTransform';

export interface RenderBlockSnapshot {
  readonly id: string;
  readonly material: BlockMaterialId;
  readonly state: BlockState;
  readonly position: Vec2;
  readonly width: number;
  readonly height: number;
  /** World rotation in degrees, counter-clockwise positive. */
  readonly rotationDeg: number;
}

export interface RenderPigSnapshot {
  readonly id: string;
  readonly pigType: PigTypeId;
  readonly state: PigState;
  readonly position: Vec2;
  readonly radius: number;
}

export interface RenderBirdSnapshot {
  readonly id: string;
  readonly birdType: BirdTypeId;
  readonly state: BirdState;
  readonly position: Vec2;
  readonly radius: number;
  /** World rotation in radians, counter-clockwise positive. */
  readonly rotationRad: number;
}

export interface RenderParticleSnapshot {
  readonly active?: boolean;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly colorKey: string;
}

export interface RenderSlingshotSnapshot {
  readonly anchor: Vec2;
  readonly bandTarget: Vec2 | null;
}

export interface RenderSceneSnapshot {
  readonly slingshot: RenderSlingshotSnapshot | null;
  readonly blocks: readonly RenderBlockSnapshot[];
  readonly pigs: readonly RenderPigSnapshot[];
  readonly birds: readonly RenderBirdSnapshot[];
  readonly particles: readonly RenderParticleSnapshot[];
  readonly trajectory: readonly Vec2[];
}

export interface ScreenBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly center: Vec2;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

const TAU = Math.PI * 2;
const GROUND_THICKNESS_WORLD = 0.6;
const TRAJECTORY_DOT_RADIUS_PX = 3;
const SLING_POST_WIDTH_PX = 12;
const SLING_POST_HEIGHT_WORLD = 0.8;

function blockPatternPoints(pattern: BlockPattern, width: number, height: number): Vec2[] {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  if (pattern === 'grain') {
    return [
      { x: -halfWidth, y: -halfHeight / 3 },
      { x: halfWidth, y: -halfHeight / 3 },
      { x: -halfWidth, y: halfHeight / 3 },
      { x: halfWidth, y: halfHeight / 3 },
    ];
  }
  if (pattern === 'facets') {
    return [
      { x: -halfWidth, y: halfHeight },
      { x: 0, y: -halfHeight },
      { x: halfWidth, y: halfHeight },
    ];
  }
  return [
    { x: -halfWidth, y: 0 },
    { x: halfWidth, y: 0 },
    { x: 0, y: -halfHeight },
    { x: 0, y: halfHeight },
  ];
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  points: readonly Vec2[],
  close: boolean,
): void {
  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) {
      ctx.moveTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }
  });
  if (close) {
    ctx.closePath();
  }
  ctx.stroke();
}

function paintCrack(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.strokeStyle = COLORS.crack;
  ctx.lineWidth = 2;
  strokePolyline(
    ctx,
    [
      { x: -width * 0.25, y: -height * 0.4 },
      { x: -width * 0.05, y: -height * 0.1 },
      { x: width * 0.15, y: height * 0.15 },
      { x: width * 0.3, y: height * 0.4 },
    ],
    false,
  );
}

export function computeBlockScreenBounds(
  block: RenderBlockSnapshot,
  viewport: ViewportTransform,
): ScreenBounds {
  const rotated = rotateBoundingBox(block.width, block.height, block.rotationDeg);
  const center = worldToScreenCss(viewport, block.position.x, block.position.y);
  const halfWidth = rotated.halfWidth * viewport.scale;
  const halfHeight = rotated.halfHeight * viewport.scale;
  return {
    left: center.x - halfWidth,
    top: center.y - halfHeight,
    right: center.x + halfWidth,
    bottom: center.y + halfHeight,
    center,
    halfWidth,
    halfHeight,
  };
}

export function paintBackground(ctx: CanvasRenderingContext2D, viewport: ViewportTransform): void {
  const topLeft = worldToScreenCss(viewport, 0, WORLD_HEIGHT);
  ctx.save();
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(topLeft.x, topLeft.y, WORLD_WIDTH * viewport.scale, WORLD_HEIGHT * viewport.scale);
  ctx.restore();
}

export function paintGround(ctx: CanvasRenderingContext2D, viewport: ViewportTransform): void {
  const groundTopLeft = worldToScreenCss(viewport, 0, 0);
  ctx.save();
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(
    groundTopLeft.x,
    groundTopLeft.y,
    WORLD_WIDTH * viewport.scale,
    GROUND_THICKNESS_WORLD * viewport.scale,
  );
  ctx.restore();
}

export function paintSlingshot(
  ctx: CanvasRenderingContext2D,
  slingshot: RenderSlingshotSnapshot,
  viewport: ViewportTransform,
): void {
  const anchor = worldToScreenCss(viewport, slingshot.anchor.x, slingshot.anchor.y);
  ctx.save();
  ctx.fillStyle = COLORS.slingshot;
  ctx.fillRect(
    anchor.x - SLING_POST_WIDTH_PX / 2,
    anchor.y,
    SLING_POST_WIDTH_PX,
    SLING_POST_HEIGHT_WORLD * viewport.scale,
  );
  ctx.fillRect(
    anchor.x - 0.25 * viewport.scale,
    anchor.y - 0.15 * viewport.scale,
    0.5 * viewport.scale,
    0.4 * viewport.scale,
  );
  if (slingshot.bandTarget) {
    const target = worldToScreenCss(viewport, slingshot.bandTarget.x, slingshot.bandTarget.y);
    ctx.strokeStyle = COLORS.slingshot;
    ctx.lineWidth = 4;
    strokePolyline(
      ctx,
      [
        { x: anchor.x - SLING_POST_WIDTH_PX / 2, y: anchor.y },
        { x: target.x, y: target.y },
        { x: anchor.x + SLING_POST_WIDTH_PX / 2, y: anchor.y },
      ],
      false,
    );
  }
  ctx.restore();
}

export function paintBlock(
  ctx: CanvasRenderingContext2D,
  block: RenderBlockSnapshot,
  viewport: ViewportTransform,
): void {
  if (block.state === 'destroyed') {
    return;
  }
  const style = BLOCK_STYLES[block.material];
  const center = worldToScreenCss(viewport, block.position.x, block.position.y);
  const width = block.width * viewport.scale;
  const height = block.height * viewport.scale;
  const rotation = (-block.rotationDeg * Math.PI) / 180;

  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(rotation);

  ctx.fillStyle = style.fill;
  ctx.fillRect(-width / 2, -height / 2, width, height);

  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 2;
  ctx.strokeRect(-width / 2, -height / 2, width, height);
  strokePolyline(ctx, blockPatternPoints(style.pattern, width, height), false);

  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.label, 0, 0);

  if (block.state === 'damaged') {
    paintCrack(ctx, width, height);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(DAMAGED_MARKER, 0, -height * 0.25);
  }
  ctx.restore();
}

export function paintBlocks(
  ctx: CanvasRenderingContext2D,
  blocks: readonly RenderBlockSnapshot[],
  viewport: ViewportTransform,
): void {
  for (const block of blocks) {
    paintBlock(ctx, block, viewport);
  }
}

export function paintPig(
  ctx: CanvasRenderingContext2D,
  pig: RenderPigSnapshot,
  viewport: ViewportTransform,
): void {
  if (pig.state === 'defeated') {
    return;
  }
  const style = PIG_STYLES[pig.pigType];
  const center = worldToScreenCss(viewport, pig.position.x, pig.position.y);
  const radius = pig.radius * viewport.scale;

  ctx.save();
  ctx.fillStyle = style.fill;
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style.outlineWidth;
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, TAU);
  ctx.stroke();

  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.label, center.x, center.y);
  ctx.restore();
}

export function paintPigs(
  ctx: CanvasRenderingContext2D,
  pigs: readonly RenderPigSnapshot[],
  viewport: ViewportTransform,
): void {
  for (const pig of pigs) {
    paintPig(ctx, pig, viewport);
  }
}

export function paintBird(
  ctx: CanvasRenderingContext2D,
  bird: RenderBirdSnapshot,
  viewport: ViewportTransform,
): void {
  if (bird.state === 'spent') {
    return;
  }
  const style = BIRD_STYLES[bird.birdType];
  const center = worldToScreenCss(viewport, bird.position.x, bird.position.y);
  const radius = bird.radius * viewport.scale;

  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(screenRotationRad(bird.rotationRad));

  ctx.fillStyle = style.fill;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style.outlineWidth;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.stroke();

  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.label, 0, 0);
  ctx.restore();
}

export function paintBirds(
  ctx: CanvasRenderingContext2D,
  birds: readonly RenderBirdSnapshot[],
  viewport: ViewportTransform,
): void {
  for (const bird of birds) {
    paintBird(ctx, bird, viewport);
  }
}

export function paintParticle(
  ctx: CanvasRenderingContext2D,
  particle: RenderParticleSnapshot,
  viewport: ViewportTransform,
): void {
  if (particle.active === false) {
    return;
  }
  const center = worldToScreenCss(viewport, particle.x, particle.y);
  ctx.save();
  ctx.fillStyle = resolveParticleColor(particle.colorKey);
  ctx.beginPath();
  ctx.arc(center.x, center.y, particle.size * viewport.scale, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function paintParticles(
  ctx: CanvasRenderingContext2D,
  particles: readonly RenderParticleSnapshot[],
  viewport: ViewportTransform,
): void {
  for (const particle of particles) {
    paintParticle(ctx, particle, viewport);
  }
}

export function paintTrajectory(
  ctx: CanvasRenderingContext2D,
  points: readonly Vec2[],
  viewport: ViewportTransform,
): void {
  if (points.length === 0) {
    return;
  }
  ctx.save();
  ctx.fillStyle = COLORS.trajectory;
  for (const point of points) {
    const screen = worldToScreenCss(viewport, point.x, point.y);
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, TRAJECTORY_DOT_RADIUS_PX, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function paintScene(
  ctx: CanvasRenderingContext2D,
  snapshot: RenderSceneSnapshot,
  viewport: ViewportTransform,
): void {
  const handlers: LayerHandlers = {
    clear: () => {
      ctx.save();
      ctx.clearRect(0, 0, viewport.cssWidth, viewport.cssHeight);
      ctx.restore();
    },
    background: () => paintBackground(ctx, viewport),
    ground: () => paintGround(ctx, viewport),
    slingshot: () => {
      if (snapshot.slingshot) {
        paintSlingshot(ctx, snapshot.slingshot, viewport);
      }
    },
    blocks: () => paintBlocks(ctx, snapshot.blocks, viewport),
    pigs: () => paintPigs(ctx, snapshot.pigs, viewport),
    birds: () => paintBirds(ctx, snapshot.birds, viewport),
    particles: () => paintParticles(ctx, snapshot.particles, viewport),
    trajectory: () => paintTrajectory(ctx, snapshot.trajectory, viewport),
  };
  runLayers(handlers);
}

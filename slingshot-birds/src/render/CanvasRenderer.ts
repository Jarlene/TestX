/**
 * Canvas renderer entry point (DPR scaling, layer orchestration, trajectory
 * preview and debug overlay).
 */

import { TRAJECTORY_SAMPLE_COUNT } from '../core/constants';
import type { Phase, Vec2 } from '../core/types';
import {
  paintBackground,
  paintBirds,
  paintBlocks,
  paintGround,
  paintParticles,
  paintPigs,
  paintSlingshot,
  paintTrajectory,
} from './entityPainter';
import type { RenderSceneSnapshot } from './entityPainter';
import { runLayers } from './layers';
import type { LayerHandlers } from './layers';
import { COLORS } from './theme';
import {
  clampDpr,
  computeDprBufferSize,
  createViewportTransform,
  worldToScreenCss,
} from './viewportTransform';
import type { ViewportTransform } from './viewportTransform';

export interface CanvasLike {
  width: number;
  height: number;
  getContext(contextId: '2d'): CanvasRenderingContext2D | null;
}

export interface RenderSettings {
  readonly trajectoryPreview: boolean;
  readonly debugOverlay?: boolean;
}

export interface RenderDecorationSnapshot {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: string;
}

export interface RenderDebugLabel {
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export interface RenderDebugSnapshot {
  readonly labels: readonly RenderDebugLabel[];
}

export interface RenderState {
  readonly phase: Phase;
  readonly settings: RenderSettings;
  readonly scene: RenderSceneSnapshot;
  readonly decorations?: readonly RenderDecorationSnapshot[];
  readonly debug?: RenderDebugSnapshot | null;
}

const TAU = Math.PI * 2;

function visibleTrajectoryPoints(state: RenderState): readonly Vec2[] {
  if (state.phase !== 'aiming' || state.settings.trajectoryPreview !== true) {
    return [];
  }
  return state.scene.trajectory.slice(0, TRAJECTORY_SAMPLE_COUNT);
}

export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D | null;
  private viewport: ViewportTransform;

  constructor(private readonly canvas: CanvasLike) {
    this.ctx = canvas.getContext('2d');
    this.viewport = createViewportTransform(canvas.width, canvas.height);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const effectiveDpr = clampDpr(dpr);
    const buffer = computeDprBufferSize(cssWidth, cssHeight, effectiveDpr);
    this.canvas.width = buffer.width;
    this.canvas.height = buffer.height;
    this.viewport = createViewportTransform(cssWidth, cssHeight);
    this.ctx?.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);
  }

  renderFrame(renderState: RenderState): void {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    const viewport = this.viewport;

    const handlers: LayerHandlers = {
      clear: () => {
        ctx.save();
        ctx.clearRect(0, 0, viewport.cssWidth, viewport.cssHeight);
        ctx.fillStyle = COLORS.clear;
        ctx.fillRect(0, 0, viewport.cssWidth, viewport.cssHeight);
        ctx.restore();
      },
      background: () => paintBackground(ctx, viewport),
      ground: () => paintGround(ctx, viewport),
      decorations: () => {
        for (const decoration of renderState.decorations ?? []) {
          const center = worldToScreenCss(viewport, decoration.x, decoration.y);
          ctx.save();
          ctx.fillStyle = decoration.color;
          ctx.beginPath();
          ctx.arc(center.x, center.y, decoration.radius * viewport.scale, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      },
      slingshot: () => {
        if (renderState.scene.slingshot) {
          paintSlingshot(ctx, renderState.scene.slingshot, viewport);
        }
      },
      blocks: () => paintBlocks(ctx, renderState.scene.blocks, viewport),
      pigs: () => paintPigs(ctx, renderState.scene.pigs, viewport),
      birds: () => paintBirds(ctx, renderState.scene.birds, viewport),
      particles: () => paintParticles(ctx, renderState.scene.particles, viewport),
      trajectory: () => paintTrajectory(ctx, visibleTrajectoryPoints(renderState), viewport),
      debug: () => {
        if (renderState.settings.debugOverlay !== true) {
          return;
        }
        const debug = renderState.debug;
        if (!debug) {
          return;
        }
        ctx.save();
        ctx.fillStyle = COLORS.text;
        ctx.font = '12px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        for (const label of debug.labels) {
          const point = worldToScreenCss(viewport, label.x, label.y);
          ctx.fillText(label.text, point.x, point.y);
        }
        ctx.restore();
      },
    };

    runLayers(handlers);
  }
}

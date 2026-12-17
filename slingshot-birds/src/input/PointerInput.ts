/**
 * Pointer aiming pure functions and first-pointer input adapter (design §11.1).
 */

import {
  MAX_LAUNCH_SPEED,
  MAX_STRETCH,
  MIN_LAUNCH_STRETCH,
  SLING_ANCHOR,
  SLING_HIT_RADIUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../core/constants';
import { add, distance, length, normalize, scale, subtract } from '../core/geometry';
import type { AimInputMode } from './types';
import type { Phase, TopState, Vec2 } from '../core/types';
import type {
  InputCommand,
  LaunchCommand,
  PointerAimEndCommand,
  PointerAimMoveCommand,
  PointerAimStartCommand,
  PointerCancelCommand,
  TriggerAbilityCommand,
} from './types';

const COMPARISON_EPSILON = 1e-9;

export interface CanvasRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ViewportSize {
  readonly cssWidth: number;
  readonly cssHeight: number;
}

export interface PointerStretch {
  readonly pointer: Vec2;
  readonly rawVec: Vec2;
  readonly stretch: number;
  readonly stretchVec: Vec2;
  readonly birdPosition: Vec2;
  readonly launchDirection: Vec2;
  readonly launchSpeed: number;
  readonly launchVelocity: Vec2;
}

function isFiniteVec2(value: Vec2): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y);
}

function negate(v: Vec2): Vec2 {
  return {
    x: v.x === 0 ? 0 : -v.x,
    y: v.y === 0 ? 0 : -v.y,
  };
}

export function toWorldPoint(
  clientX: number,
  clientY: number,
  rect: CanvasRect,
  viewport: ViewportSize,
): Vec2 | null {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    !Number.isFinite(viewport.cssWidth) ||
    !Number.isFinite(viewport.cssHeight) ||
    viewport.cssWidth <= 0 ||
    viewport.cssHeight <= 0
  ) {
    return null;
  }

  const cssX = ((clientX - rect.left) / rect.width) * viewport.cssWidth;
  const cssY = ((clientY - rect.top) / rect.height) * viewport.cssHeight;
  const viewportScale = Math.min(
    viewport.cssWidth / WORLD_WIDTH,
    viewport.cssHeight / WORLD_HEIGHT,
  );
  const offsetX = (viewport.cssWidth - WORLD_WIDTH * viewportScale) / 2;
  const offsetY = (viewport.cssHeight - WORLD_HEIGHT * viewportScale) / 2;
  const worldX = (cssX - offsetX) / viewportScale;
  const worldY = WORLD_HEIGHT - (cssY - offsetY) / viewportScale;

  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) {
    return null;
  }
  return { x: worldX, y: worldY };
}

export function computeStretch(
  pointerWorld: Vec2,
  anchor: Vec2 = SLING_ANCHOR,
): PointerStretch | null {
  if (!isFiniteVec2(pointerWorld) || !isFiniteVec2(anchor)) {
    return null;
  }
  const rawVec = subtract(pointerWorld, anchor);
  const rawLength = length(rawVec);
  if (!Number.isFinite(rawLength)) {
    return null;
  }
  const stretch = Math.min(rawLength, MAX_STRETCH);
  const unit = normalize(rawVec);
  const stretchVec = scale(unit, stretch);
  const birdPosition = add(anchor, stretchVec);
  const launchDirection = negate(unit);
  const launchSpeed = (stretch / MAX_STRETCH) * MAX_LAUNCH_SPEED;
  const launchVelocity = scale(launchDirection, launchSpeed);
  return {
    pointer: { x: pointerWorld.x, y: pointerWorld.y },
    rawVec,
    stretch,
    stretchVec,
    birdPosition,
    launchDirection,
    launchSpeed,
    launchVelocity,
  };
}

export function hitTest(
  pointerWorld: Vec2,
  birdCenter: Vec2,
  radius: number = SLING_HIT_RADIUS,
): boolean {
  if (
    !isFiniteVec2(pointerWorld) ||
    !isFiniteVec2(birdCenter) ||
    !Number.isFinite(radius) ||
    radius < 0
  ) {
    return false;
  }
  return distance(pointerWorld, birdCenter) <= radius + COMPARISON_EPSILON;
}

export function shouldLaunch(stretch: number): boolean {
  return Number.isFinite(stretch) && stretch + COMPARISON_EPSILON >= MIN_LAUNCH_STRETCH;
}

export interface PointerEventLike {
  readonly pointerId: number;
  readonly pointerType?: string;
  readonly button?: number;
  readonly clientX: number;
  readonly clientY: number;
  preventDefault(): void;
}

export interface PreventableEventLike {
  preventDefault(): void;
}

export interface PointerLayout {
  readonly rect: CanvasRect;
  readonly viewport: ViewportSize;
}

export interface PointerInputContext {
  readonly topState: TopState;
  readonly phase: Phase;
  readonly aimMode: AimInputMode | null;
  readonly birdPosition: Vec2;
  readonly blocked: boolean;
}

export type PointerEventListener = (event: unknown) => void;

export interface PointerEventTargetLike {
  addEventListener(
    type: string,
    listener: PointerEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: PointerEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

export interface CanvasStyleLike {
  touchAction: string;
  userSelect: string;
}

export interface PointerCanvasLike extends PointerEventTargetLike {
  readonly style?: CanvasStyleLike;
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
}

export interface PointerInputOptions {
  readonly canvas: PointerCanvasLike;
  readonly windowTarget: PointerEventTargetLike;
  readonly getLayout: () => PointerLayout;
  readonly getContext: () => PointerInputContext;
  readonly onCommand: (command: InputCommand) => void;
}

const TOUCH_MOVE_OPTIONS: AddEventListenerOptions = { passive: false };

function canProcessPointer(context: PointerInputContext): boolean {
  return context.topState === 'playing' && !context.blocked && context.aimMode !== 'keyboard';
}

function preventDefaultOf(event: unknown): void {
  if (typeof event !== 'object' || event === null) {
    return;
  }
  const candidate = event as Partial<PreventableEventLike>;
  if (typeof candidate.preventDefault === 'function') {
    candidate.preventDefault();
  }
}

export class PointerInput {
  private readonly options: PointerInputOptions;
  private activePointerId: number | null = null;
  private hasCapture = false;
  private readonly initialTouchAction: string | null;
  private readonly initialUserSelect: string | null;

  constructor(options: PointerInputOptions) {
    this.options = options;
    const style = options.canvas.style;
    if (style) {
      this.initialTouchAction = style.touchAction;
      this.initialUserSelect = style.userSelect;
      style.touchAction = 'none';
      style.userSelect = 'none';
    } else {
      this.initialTouchAction = null;
      this.initialUserSelect = null;
    }
    this.bind();
  }

  getActivePointerId(): number | null {
    return this.activePointerId;
  }

  reset(): void {
    if (this.activePointerId !== null) {
      this.endTracking(this.activePointerId);
    }
  }

  dispose(): void {
    this.reset();
    this.unbind();
    const style = this.options.canvas.style;
    if (style) {
      if (this.initialTouchAction !== null) {
        style.touchAction = this.initialTouchAction;
      }
      if (this.initialUserSelect !== null) {
        style.userSelect = this.initialUserSelect;
      }
    }
  }

  private bind(): void {
    const { canvas, windowTarget } = this.options;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('lostpointercapture', this.onLostPointerCapture);
    canvas.addEventListener('touchmove', this.onTouchMove, TOUCH_MOVE_OPTIONS);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    windowTarget.addEventListener('pointermove', this.onPointerMove);
    windowTarget.addEventListener('pointerup', this.onPointerUp);
    windowTarget.addEventListener('pointercancel', this.onPointerCancel);
  }

  private unbind(): void {
    const { canvas, windowTarget } = this.options;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('lostpointercapture', this.onLostPointerCapture);
    canvas.removeEventListener('touchmove', this.onTouchMove, TOUCH_MOVE_OPTIONS);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    windowTarget.removeEventListener('pointermove', this.onPointerMove);
    windowTarget.removeEventListener('pointerup', this.onPointerUp);
    windowTarget.removeEventListener('pointercancel', this.onPointerCancel);
  }

  private emit(command: InputCommand): void {
    this.options.onCommand(command);
  }

  private worldFromEvent(event: PointerEventLike): Vec2 | null {
    const layout = this.options.getLayout();
    return toWorldPoint(event.clientX, event.clientY, layout.rect, layout.viewport);
  }

  private tryCapture(pointerId: number): boolean {
    const capture = this.options.canvas.setPointerCapture;
    if (typeof capture !== 'function') {
      return false;
    }
    try {
      capture.call(this.options.canvas, pointerId);
      return true;
    } catch {
      return false;
    }
  }

  private endTracking(pointerId: number): void {
    this.activePointerId = null;
    if (!this.hasCapture) {
      return;
    }
    this.hasCapture = false;
    const release = this.options.canvas.releasePointerCapture;
    if (typeof release !== 'function') {
      return;
    }
    try {
      release.call(this.options.canvas, pointerId);
    } catch {
      // Releasing pointer capture is best-effort.
    }
  }

  private cancelActive(pointerId: number, emitCancel: boolean): void {
    if (this.activePointerId !== pointerId) {
      return;
    }
    this.endTracking(pointerId);
    if (emitCancel) {
      const command: PointerCancelCommand = { type: 'PointerCancel', pointerId };
      this.emit(command);
    }
  }

  private readonly onPointerDown = (event: unknown): void => {
    preventDefaultOf(event);
    const pointerEvent = event as PointerEventLike;
    if (!Number.isFinite(pointerEvent.pointerId)) {
      return;
    }
    if (this.activePointerId !== null) {
      return;
    }
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) {
      return;
    }
    const context = this.options.getContext();
    if (!canProcessPointer(context)) {
      return;
    }
    const world = this.worldFromEvent(pointerEvent);
    if (world === null) {
      return;
    }

    if (context.phase === 'ready') {
      if (context.aimMode !== null) {
        return;
      }
      if (!hitTest(world, context.birdPosition)) {
        return;
      }
      this.activePointerId = pointerEvent.pointerId;
      this.hasCapture = this.tryCapture(pointerEvent.pointerId);
      const command: PointerAimStartCommand = {
        type: 'PointerAimStart',
        pointerId: pointerEvent.pointerId,
        world,
      };
      this.emit(command);
      return;
    }

    if (context.phase === 'flying') {
      const command: TriggerAbilityCommand = { type: 'TriggerAbility', source: 'pointer' };
      this.emit(command);
    }
  };

  private readonly onPointerMove = (event: unknown): void => {
    const pointerEvent = event as PointerEventLike;
    if (!Number.isFinite(pointerEvent.pointerId)) {
      return;
    }
    if (this.activePointerId === null || pointerEvent.pointerId !== this.activePointerId) {
      return;
    }
    const context = this.options.getContext();
    if (!canProcessPointer(context)) {
      this.cancelActive(pointerEvent.pointerId, false);
      return;
    }
    const world = this.worldFromEvent(pointerEvent);
    if (world === null) {
      return;
    }
    const command: PointerAimMoveCommand = {
      type: 'PointerAimMove',
      pointerId: pointerEvent.pointerId,
      world,
    };
    this.emit(command);
  };

  private readonly onPointerUp = (event: unknown): void => {
    const pointerEvent = event as PointerEventLike;
    if (!Number.isFinite(pointerEvent.pointerId)) {
      return;
    }
    if (this.activePointerId === null || pointerEvent.pointerId !== this.activePointerId) {
      return;
    }
    const context = this.options.getContext();
    if (!canProcessPointer(context)) {
      this.cancelActive(pointerEvent.pointerId, false);
      return;
    }
    const pointerId = pointerEvent.pointerId;
    const world = this.worldFromEvent(pointerEvent);
    const stretch = world === null ? null : computeStretch(world);
    if (world === null || stretch === null) {
      this.cancelActive(pointerId, true);
      return;
    }

    this.endTracking(pointerId);
    if (shouldLaunch(stretch.stretch)) {
      const launch: LaunchCommand = {
        type: 'Launch',
        source: 'pointer',
        direction: stretch.launchDirection,
        speed: stretch.launchSpeed,
        stretch: stretch.stretch,
      };
      this.emit(launch);
      const end: PointerAimEndCommand = {
        type: 'PointerAimEnd',
        pointerId,
        world,
        stretch: stretch.stretch,
      };
      this.emit(end);
      return;
    }

    const cancel: PointerCancelCommand = { type: 'PointerCancel', pointerId };
    this.emit(cancel);
  };

  private readonly onPointerCancel = (event: unknown): void => {
    const pointerEvent = event as PointerEventLike;
    if (!Number.isFinite(pointerEvent.pointerId)) {
      return;
    }
    if (this.activePointerId === null || pointerEvent.pointerId !== this.activePointerId) {
      return;
    }
    this.cancelActive(pointerEvent.pointerId, true);
  };

  private readonly onLostPointerCapture = (event: unknown): void => {
    const pointerEvent = event as PointerEventLike;
    if (!Number.isFinite(pointerEvent.pointerId)) {
      return;
    }
    if (this.activePointerId === null || pointerEvent.pointerId !== this.activePointerId) {
      return;
    }
    this.hasCapture = false;
    this.cancelActive(pointerEvent.pointerId, true);
  };

  private readonly onTouchMove = (event: unknown): void => {
    preventDefaultOf(event);
  };

  private readonly onContextMenu = (event: unknown): void => {
    preventDefaultOf(event);
  };
}

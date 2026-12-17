import { clampVolume } from '../../core/settings';
import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface SettingsViewSettings {
  readonly masterVolume?: number;
  readonly musicVolume?: number;
  readonly sfxVolume?: number;
  readonly muted?: boolean;
  readonly trajectoryPreview?: boolean;
}

export interface SettingsPatch {
  readonly masterVolume?: number;
  readonly musicVolume?: number;
  readonly sfxVolume?: number;
  readonly muted?: boolean;
  readonly trajectoryPreview?: boolean;
}

export interface SettingsViewState {
  readonly settings?: SettingsViewSettings;
  readonly masterVolume?: number;
  readonly musicVolume?: number;
  readonly sfxVolume?: number;
  readonly muted?: boolean;
  readonly trajectoryPreview?: boolean;
  readonly fullscreenSupported?: boolean;
  readonly fullscreen?: boolean;
  readonly hidden?: boolean;
}

export interface SettingsActions {
  readonly updateSettings?: (patch: SettingsPatch) => void;
  readonly requestResetProgress?: () => void;
  readonly toggleFullscreen?: () => void;
  readonly closeOverlay?: () => void;
}

export interface SettingsViewHandle {
  mount(root: HTMLElement): void;
  update(state?: SettingsViewState): void;
  destroy(): void;
}

type VolumeKey = 'masterVolume' | 'musicVolume' | 'sfxVolume';

interface NormalizedSettingsState {
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly muted: boolean;
  readonly trajectoryPreview: boolean;
  readonly fullscreenSupported: boolean;
  readonly fullscreen: boolean;
  readonly hidden: boolean;
}

interface VolumeControlDef {
  readonly key: VolumeKey;
  readonly labelKey: string;
  readonly testId: string;
}

interface VolumeControlRef {
  readonly input: HTMLInputElement;
  readonly value: HTMLElement;
}

const DEFAULT_VOLUMES: Readonly<Record<VolumeKey, number>> = {
  masterVolume: 80,
  musicVolume: 60,
  sfxVolume: 80,
};

const VOLUME_CONTROLS: readonly VolumeControlDef[] = [
  { key: 'masterVolume', labelKey: 'settings.masterVolume', testId: 'settings-master-volume' },
  { key: 'musicVolume', labelKey: 'settings.musicVolume', testId: 'settings-music-volume' },
  { key: 'sfxVolume', labelKey: 'settings.sfxVolume', testId: 'settings-sfx-volume' },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeVolume(value: unknown, fallback: number): number {
  return typeof value === 'number' ? clampVolume(value, fallback) : fallback;
}

function parseVolume(value: string, fallback: number): number {
  return clampVolume(Number(value), fallback);
}

function readSetting(
  source: Record<string, unknown>,
  nested: Record<string, unknown>,
  key: string,
): unknown {
  if (Object.prototype.hasOwnProperty.call(nested, key)) {
    return nested[key];
  }
  return source[key];
}

function normalizeSettingsState(input: unknown): NormalizedSettingsState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  const nested: Record<string, unknown> = isRecord(source.settings) ? source.settings : source;
  const masterVolume = normalizeVolume(
    readSetting(source, nested, 'masterVolume'),
    DEFAULT_VOLUMES.masterVolume,
  );
  const musicVolume = normalizeVolume(
    readSetting(source, nested, 'musicVolume'),
    DEFAULT_VOLUMES.musicVolume,
  );
  const sfxVolume = normalizeVolume(
    readSetting(source, nested, 'sfxVolume'),
    DEFAULT_VOLUMES.sfxVolume,
  );
  const mutedRaw = readSetting(source, nested, 'muted');
  const trajectoryRaw = readSetting(source, nested, 'trajectoryPreview');
  return {
    masterVolume,
    musicVolume,
    sfxVolume,
    muted: typeof mutedRaw === 'boolean' ? mutedRaw : false,
    trajectoryPreview: typeof trajectoryRaw === 'boolean' ? trajectoryRaw : true,
    fullscreenSupported: source.fullscreenSupported === true,
    fullscreen: source.fullscreen === true,
    hidden: source.hidden === true,
  };
}

export function createSettingsView(actions: SettingsActions = {}): SettingsViewHandle {
  let container: HTMLElement | null = null;
  let sliders: Partial<Record<VolumeKey, VolumeControlRef>> = {};
  let mutedInput: HTMLInputElement | null = null;
  let trajectoryInput: HTMLInputElement | null = null;
  let fullscreenButton: HTMLButtonElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedSettingsState = normalizeSettingsState(undefined);

  function updateVolumeDisplay(key: VolumeKey): void {
    const ref = sliders[key];
    if (!ref) {
      return;
    }
    const value = state[key];
    ref.input.value = String(value);
    ref.value.textContent = String(value);
  }

  function handleVolume(key: VolumeKey, raw: string): void {
    const value = parseVolume(raw, DEFAULT_VOLUMES[key]);
    if (value === state[key]) {
      return;
    }
    if (key === 'masterVolume') {
      state = { ...state, masterVolume: value };
      actions.updateSettings?.({ masterVolume: value });
    } else if (key === 'musicVolume') {
      state = { ...state, musicVolume: value };
      actions.updateSettings?.({ musicVolume: value });
    } else {
      state = { ...state, sfxVolume: value };
      actions.updateSettings?.({ sfxVolume: value });
    }
    updateVolumeDisplay(key);
  }

  function handleMuted(checked: boolean): void {
    if (checked === state.muted) {
      return;
    }
    state = { ...state, muted: checked };
    actions.updateSettings?.({ muted: checked });
  }

  function handleTrajectoryPreview(checked: boolean): void {
    if (checked === state.trajectoryPreview) {
      return;
    }
    state = { ...state, trajectoryPreview: checked };
    actions.updateSettings?.({ trajectoryPreview: checked });
  }

  function render(): void {
    if (!container) {
      return;
    }
    container.hidden = state.hidden;
    for (const control of VOLUME_CONTROLS) {
      const ref = sliders[control.key];
      if (!ref) {
        continue;
      }
      const value = state[control.key];
      ref.input.value = String(value);
      ref.value.textContent = String(value);
    }
    if (mutedInput) {
      mutedInput.checked = state.muted;
    }
    if (trajectoryInput) {
      trajectoryInput.checked = state.trajectoryPreview;
    }
    if (fullscreenButton) {
      fullscreenButton.hidden = !state.fullscreenSupported;
      fullscreenButton.textContent = state.fullscreenSupported
        ? state.fullscreen
          ? t('settings.exitFullscreen')
          : t('settings.fullscreen')
        : '';
      fullscreenButton.setAttribute('aria-pressed', state.fullscreen ? 'true' : 'false');
    }
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const title = createEl(doc, 'h1', {
        className: 'settings-view__title',
        text: t('settings.title'),
      });
      title.id = 'settings-view-title';

      const body = createEl(doc, 'div', { className: 'settings-view__body' });

      for (const control of VOLUME_CONTROLS) {
        const inputId = `${control.testId}-input`;
        const label = createEl(doc, 'label', {
          className: 'settings-view__label',
          text: t(control.labelKey),
        });
        label.htmlFor = inputId;

        const input = createEl(doc, 'input', { className: 'settings-view__slider' });
        input.type = 'range';
        input.id = inputId;
        input.name = control.key;
        input.min = '0';
        input.max = '100';
        input.step = '10';
        input.value = String(state[control.key]);
        input.setAttribute('data-testid', control.testId);
        input.setAttribute('aria-label', t(control.labelKey));

        const valueEl = createEl(doc, 'span', {
          className: 'settings-view__value',
          text: String(state[control.key]),
        });
        valueEl.setAttribute('data-testid', `${control.testId}-value`);

        const handler = (): void => {
          handleVolume(control.key, input.value);
        };
        disposers.push(on(input, 'input', handler));
        disposers.push(on(input, 'change', handler));

        sliders[control.key] = { input, value: valueEl };
        body.appendChild(
          createEl(doc, 'div', {
            className: 'settings-view__volume',
            children: [label, input, valueEl],
          }),
        );
      }

      const mutedEl = createEl(doc, 'input', { className: 'settings-view__checkbox' });
      mutedEl.type = 'checkbox';
      mutedEl.checked = state.muted;
      mutedEl.setAttribute('data-testid', 'settings-muted');
      mutedInput = mutedEl;
      disposers.push(on(mutedEl, 'change', () => handleMuted(mutedEl.checked)));
      body.appendChild(
        createEl(doc, 'label', {
          className: 'settings-view__toggle',
          children: [
            mutedEl,
            createEl(doc, 'span', {
              className: 'settings-view__toggle-label',
              text: t('settings.muted'),
            }),
          ],
        }),
      );

      const trajectoryEl = createEl(doc, 'input', { className: 'settings-view__checkbox' });
      trajectoryEl.type = 'checkbox';
      trajectoryEl.checked = state.trajectoryPreview;
      trajectoryEl.setAttribute('data-testid', 'settings-trajectory-preview');
      trajectoryInput = trajectoryEl;
      disposers.push(
        on(trajectoryEl, 'change', () => handleTrajectoryPreview(trajectoryEl.checked)),
      );
      body.appendChild(
        createEl(doc, 'label', {
          className: 'settings-view__toggle',
          children: [
            trajectoryEl,
            createEl(doc, 'span', {
              className: 'settings-view__toggle-label',
              text: t('settings.trajectoryPreview'),
            }),
          ],
        }),
      );

      const fullscreenEl = createEl(doc, 'button', {
        className: 'view-button settings-view__fullscreen',
      });
      fullscreenEl.type = 'button';
      fullscreenEl.setAttribute('data-testid', 'settings-fullscreen');
      disposers.push(
        on(fullscreenEl, 'click', () => {
          actions.toggleFullscreen?.();
        }),
      );
      fullscreenButton = fullscreenEl;

      const resetButton = createEl(doc, 'button', {
        className: 'view-button view-button--danger settings-view__reset',
        text: t('settings.resetProgress'),
      });
      resetButton.type = 'button';
      resetButton.setAttribute('data-testid', 'settings-reset');
      disposers.push(
        on(resetButton, 'click', () => {
          actions.requestResetProgress?.();
        }),
      );

      const backButton = createEl(doc, 'button', {
        className: 'view-button settings-view__back',
        text: t('settings.back'),
      });
      backButton.type = 'button';
      backButton.setAttribute('data-testid', 'settings-back');
      disposers.push(
        on(backButton, 'click', () => {
          actions.closeOverlay?.();
        }),
      );

      const footer = createEl(doc, 'div', {
        className: 'settings-view__actions',
        children: [fullscreenEl, resetButton, backButton],
      });

      container = createEl(doc, 'div', {
        className: 'view settings-view',
        children: [title, body, footer],
      });
      container.setAttribute('role', 'dialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', title.id);
      root.appendChild(container);
      render();
    },

    update(next?: SettingsViewState): void {
      state = normalizeSettingsState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      sliders = {};
      mutedInput = null;
      trajectoryInput = null;
      fullscreenButton = null;
      container?.remove();
      container = null;
    },
  };
}

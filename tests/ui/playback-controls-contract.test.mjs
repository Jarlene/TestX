/* @vitest-environment jsdom */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { PlaybackControls } from '../../src/ui/adapters/PlaybackControls';

describe('PlaybackControls independent public contract adapter', () => {
  afterEach(cleanup);

  it('subscribes to the injected projection, returns the original receipt and validates the public answer', async () => {
    let current = {
      revision: 0, phase: 'idle', trackId: null, requestedId: null, position: 0, volume: 0.65,
      muted: false, message: '选择一首音乐', failedId: null, requestId: '', actionId: '',
    };
    const listeners = new Set();
    const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
    const read = () => current;
    const projection = {
      revision: 1, phase: 'error', trackId: null, requestedId: null, position: 0, volume: 0.65,
      muted: false, message: '受控失败', failedId: 'golden-hour', requestId: '', actionId: 'player-1',
    };
    const receipt = {
      actionId: 'player-1', kind: 'player', version: 1, result: 'rejected', reason: '受控失败', projection,
    };
    let sentIntent;
    const channel = {
      async send(intent) {
        sentIntent = intent;
        return {
          sequence: 1, requestId: 'ui:1',
          answer: {
            actionId: 'player-1', domain: 'player', scope: 'player', channelId: 'ui', requestId: 'ui:1',
            sequence: 1, version: 1, result: 'rejected', reason: '受控失败', failedId: 'golden-hour',
            receipt, projection,
          },
        };
      },
    };
    let api;
    render(React.createElement(PlaybackControls, { channel, subscribe, read }, actions => {
      api = actions;
      return React.createElement('span', { 'data-phase': actions.projection.phase }, actions.projection.message);
    }));
    expect(api.projection.phase).toBe('idle');
    let returned;
    await act(async () => { returned = await api.play({ type: 'start', trackId: 'golden-hour' }); });
    expect(returned).toBe(receipt);
    expect(sentIntent).toEqual({ type: 'start', trackId: 'golden-hour' });
    expect(document.querySelector('span').getAttribute('data-phase')).toBe('idle');
    act(() => {
      current = { ...projection, revision: 2, phase: 'playing', failedId: null, actionId: 'player-2' };
      for (const listener of listeners) listener();
    });
    expect(document.querySelector('span').getAttribute('data-phase')).toBe('playing');

    const tampered = { send: async () => ({
      sequence: 1, requestId: 'ui:1',
      answer: {
        actionId: 'player-1', domain: 'player', scope: 'player', requestId: 'ui:1', sequence: 1, version: 1,
        result: 'rejected', failedId: 'wrong-track', receipt, projection,
      },
    }) };
    render(React.createElement(PlaybackControls, { channel: tampered, subscribe, read }, actions => {
      api = actions; return null;
    }));
    await expect(api.play({ type: 'toggle' })).rejects.toThrow('无效的公开事件回执');
  });
});

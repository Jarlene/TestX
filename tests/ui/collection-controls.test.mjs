/* @vitest-environment jsdom */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { CollectionController } from '../../src/domain/collection';
import { CollectionCommands } from '../../src/app/commands';
import { CollectionControls } from '../../src/ui/adapters/CollectionControls';
import { validateCollectionAnswer } from '../../src/contracts/events';

function memoryStorage() {
  const value = { text: null, writes: 0 };
  return {
    value,
    read: () => value.text,
    write: text => { value.writes++; value.text = text; return true; },
  };
}

describe('CollectionControls public adapter', () => {
  afterEach(cleanup);

  it('renders the reader state and returns the writer original receipt for each public command', async () => {
    const disk = memoryStorage();
    const writer = new CollectionController(disk);
    let lastReceipt;
    const commands = new CollectionCommands({
      command(intent) { lastReceipt = writer.command(intent); return lastReceipt; },
    });
    let api;
    render(React.createElement(CollectionControls, {
      channel: commands,
      subscribe: writer.subscribe,
      read: writer.snapshot,
    }, actions => {
      api = actions;
      return React.createElement('output', { 'data-count': actions.state.songs.length }, actions.state.message);
    }));

    let favorite;
    await act(async () => {
      favorite = await api.send({
        actionId: 'ui-1', kind: 'favorite', scope: 'favorites', expectedUserRevision: 0, targetId: 'golden-hour',
      });
    });
    expect(favorite).toBe(lastReceipt);
    expect(favorite).toMatchObject({
      actionId: 'ui-1', kind: 'collection', domain: 'collection', scope: 'favorites',
      version: 1, result: 'accepted',
    });
    expect(api.state.songs).toEqual(['golden-hour']);
    expect(document.querySelector('output').getAttribute('data-count')).toBe('1');
    expect(disk.value.writes).toBe(1);

    let noChange;
    await act(async () => {
      noChange = await api.send({
        actionId: 'ui-2', kind: 'favorite', scope: 'favorites', expectedUserRevision: 1, targetId: 'golden-hour',
      });
    });
    expect(noChange).toBe(lastReceipt);
    expect(noChange).toMatchObject({ actionId: 'ui-2', result: 'no-change', version: 1 });
    expect(disk.value.writes).toBe(1);

    let stale;
    await act(async () => {
      stale = await api.send({
        actionId: 'ui-3', kind: 'unfavorite', scope: 'favorites', expectedUserRevision: 0, targetId: 'golden-hour',
      });
    });
    expect(stale).toBe(lastReceipt);
    expect(stale).toMatchObject({ actionId: 'ui-3', result: 'rejected', reason: 'versionConflict', version: 1 });
    expect(api.state.songs).toEqual(['golden-hour']);
  });

  it('validates the public answer envelope and rejects tampered receipts', async () => {
    const disk = memoryStorage();
    const writer = new CollectionController(disk);
    const commands = new CollectionCommands(writer);
    const good = await commands.send({
      actionId: 'ui-4', kind: 'setPreference', scope: 'preferences', expectedUserRevision: 0, value: { reduceMotion: true },
    });
    expect(validateCollectionAnswer(good.answer, good.sequence, good.requestId)).toBe(good.answer.receipt);
    const bad = {
      send: async () => ({
        answer: { ...good.answer, version: good.answer.version + 1 },
        sequence: good.sequence, requestId: good.requestId,
      }),
    };
    const tampered = new CollectionCommands(writer);
    let api;
    render(React.createElement(CollectionControls, {
      channel: bad,
      subscribe: writer.subscribe,
      read: writer.snapshot,
    }, actions => { api = actions; return null; }));
    await expect(api.send({
      actionId: 'ui-5', kind: 'unfavorite', scope: 'favorites', expectedUserRevision: 1, targetId: 'golden-hour',
    })).rejects.toThrow('无效的公开收藏回执');
    expect(tampered).toBeInstanceOf(CollectionCommands);
  });
});

import { describe, expect, it } from 'vitest';
import { chatCommandSuggestions, parseChatSubmission } from './chat-command.js';

describe('chat commands', () => {
  it('keeps normal chat separate from owner-only slash commands', () => {
    expect(parseChatSubmission('hello', false)).toEqual({ kind: 'chat', body: 'hello' });
    expect(parseChatSubmission('/tp 10 20', false)).toEqual({ kind: 'error', message: 'Unknown command' });
    expect(parseChatSubmission('/unknown', true)).toEqual({ kind: 'error', message: 'Unknown command' });
  });

  it('rejects game-client administration commands retired in favour of Studio', () => {
    for (const command of ['/tp 10 20', '/debug-space', '/last', '/baltop']) {
      expect(parseChatSubmission(command, true)).toEqual({ kind: 'error', message: 'Unknown command' });
    }
  });

  it('sends a line to the party and says how when it is empty', () => {
    expect(parseChatSubmission('/party over here', false)).toEqual({ kind: 'party', body: 'over here' });
    expect(parseChatSubmission('/p over here', false)).toEqual({ kind: 'party', body: 'over here' });
    expect(parseChatSubmission('/p', false)).toEqual({ kind: 'error', message: 'Usage: /party <message>' });
  });

  it('parses private and ranged speech aliases without sending them as channel chat', () => {
    expect(parseChatSubmission('/tell Nathan Lambert hello there', false, ['Nathan Lambert'])).toEqual({
      kind: 'whisper', playerName: 'Nathan Lambert', body: 'hello there',
    });
    expect(parseChatSubmission('/whisper Nathan hi', false, ['Nathan'])).toEqual({
      kind: 'whisper', playerName: 'Nathan', body: 'hi',
    });
    expect(parseChatSubmission('/w Nathan hello', false, ['Nathan'])).toEqual({
      kind: 'whisper', playerName: 'Nathan', body: 'hello',
    });
    expect(parseChatSubmission('/r hello back', false)).toEqual({ kind: 'reply', body: 'hello back' });
    expect(parseChatSubmission('/reply', false).kind).toBe('error');
    expect(parseChatSubmission('/say hello', false)).toEqual({ kind: 'speech', speechKind: 'say', body: 'hello' });
    expect(parseChatSubmission('/yell hello', false)).toEqual({ kind: 'speech', speechKind: 'shout', body: 'hello' });
  });

  it('predicts the command, coordinate syntax, and matching online players', () => {
    expect(chatCommandSuggestions('/', ['Nathan'], false).some((suggestion) => suggestion.completion === '/say ')).toBe(true);
    expect(chatCommandSuggestions('/', ['Nathan'], false).some((suggestion) => suggestion.completion === '/tp ')).toBe(false);
    expect(chatCommandSuggestions('/', ['Nathan'], true).map((suggestion) => suggestion.completion)).not.toContain('/tp ');
    expect(chatCommandSuggestions('/w Na', ['Nathan'], false)[0]?.completion).toBe('/w Nathan ');
    expect(chatCommandSuggestions('/r ', ['Nathan'], false, 'Nathan')[0]?.label).toContain('To Nathan');
  });

  it('offers the test scene only to people who test the game', () => {
    expect(parseChatSubmission('/testscene', true)).toEqual({ kind: 'test-scene' }); expect(parseChatSubmission('/testscene', false)).toEqual({ kind: 'error', message: 'Unknown command' }); expect(parseChatSubmission('/testscene now', true)).toEqual({ kind: 'error', message: 'Unknown command' });
    expect(chatCommandSuggestions('/te', [], true).map(({ completion }) => completion)).toEqual(['/tell ', '/testscene ']); expect(chatCommandSuggestions('/te', [], false).map(({ completion }) => completion)).toEqual(['/tell ']);
  });
});

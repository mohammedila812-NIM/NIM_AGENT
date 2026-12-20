import { describe, it, expect } from 'vitest';
import { isValidMessage } from './protocol';

describe('Message Protocol Validation', () => {
  it('validates a correct AGENT_START message', () => {
    const valid = {
      type: 'AGENT_START',
      taskId: 'task-123',
      instruction: 'Find NVIDIA NIM pricing',
    };
    expect(isValidMessage(valid)).toBe(true);
  });

  it('rejects an invalid or foreign message schema', () => {
    const invalid = {
      type: 'UNKNOWN_ATTACK_VECTOR',
      payload: 'exploit',
    };
    expect(isValidMessage(invalid)).toBe(false);
  });

  it('validates HITL_RESPONSE message strictly', () => {
    expect(isValidMessage({ type: 'HITL_RESPONSE', taskId: 't1', approved: true })).toBe(true);
    expect(isValidMessage({ type: 'HITL_RESPONSE', taskId: 't1', approved: 'yes' })).toBe(false);
  });

  it('validates AGENT_STOP (optional taskId), PLAY_ALERT_SOUND, and CONTEXT_MENU_TASK', () => {
    expect(isValidMessage({ type: 'AGENT_STOP' })).toBe(true);
    expect(isValidMessage({ type: 'AGENT_STOP', taskId: 't-1' })).toBe(true);
    expect(isValidMessage({ type: 'PLAY_ALERT_SOUND', source: 'watch', watchId: 'w1' })).toBe(true);
    expect(isValidMessage({ type: 'CONTEXT_MENU_TASK', instruction: 'Summarize page' })).toBe(true);
    expect(isValidMessage({ type: 'PAGE_CHANGE_DETECTED', target: 'page', summary: 'x', withSound: false })).toBe(true);
  });

  it('validates optional boolean isVoiceInput on AGENT_START', () => {
    expect(isValidMessage({ type: 'AGENT_START', taskId: 't1', instruction: 'open google', isVoiceInput: true })).toBe(true);
    expect(isValidMessage({ type: 'AGENT_START', taskId: 't1', instruction: 'open google', isVoiceInput: false })).toBe(true);
    expect(isValidMessage({ type: 'AGENT_START', taskId: 't1', instruction: 'open google', isVoiceInput: 'yes' })).toBe(false);
  });
});

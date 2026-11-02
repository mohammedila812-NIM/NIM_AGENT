import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  handlePageEscapeKeyDown,
  setAgentTaskActive,
  getAgentTaskActive,
  installEscKillSwitch,
} from '../content';

describe('In-Page ESC Kill-Switch (COR-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAgentTaskActive(false, null);
    const existingPill = document.getElementById('nim-ambient-pill');
    if (existingPill) existingPill.remove();
  });

  afterEach(() => {
    setAgentTaskActive(false, null);
    const existingPill = document.getElementById('nim-ambient-pill');
    if (existingPill) existingPill.remove();
  });

  it('does NOT intercept Escape or send AGENT_STOP when no agent task is active', () => {
    const sendSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const preventSpy = vi.spyOn(event, 'preventDefault');
    const stopSpy = vi.spyOn(event, 'stopPropagation');

    const handled = handlePageEscapeKeyDown(event);

    expect(handled).toBe(false);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(preventSpy).not.toHaveBeenCalled();
    expect(stopSpy).not.toHaveBeenCalled();
  });

  it('does NOT intercept other keys (e.g. Enter, Tab) even when agent task is active', () => {
    setAgentTaskActive(true, 'task-active-1');
    const sendSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });

    const handled = handlePageEscapeKeyDown(event);

    expect(handled).toBe(false);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(getAgentTaskActive()).toBe(true);
  });

  it('intercepts Escape, calls preventDefault, and dispatches AGENT_STOP when task is active', () => {
    setAgentTaskActive(true, 'task-kill-123');
    const sendSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const preventSpy = vi.spyOn(event, 'preventDefault');
    const stopSpy = vi.spyOn(event, 'stopPropagation');

    const handled = handlePageEscapeKeyDown(event);

    expect(handled).toBe(true);
    expect(preventSpy).toHaveBeenCalled();
    expect(stopSpy).toHaveBeenCalled();
    expect(sendSpy).toHaveBeenCalledWith({
      type: 'AGENT_STOP',
      taskId: 'task-kill-123',
    });
    // Resets active state
    expect(getAgentTaskActive()).toBe(false);
  });

  it('intercepts Escape when ambient pill is present in DOM even if local flag was false', () => {
    const pill = document.createElement('div');
    pill.id = 'nim-ambient-pill';
    document.body.appendChild(pill);

    const sendSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    const handled = handlePageEscapeKeyDown(event);

    expect(handled).toBe(true);
    expect(sendSpy).toHaveBeenCalledWith({
      type: 'AGENT_STOP',
      taskId: undefined,
    });
  });

  it('cleans up window event listener when returned cleanup function is invoked', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const cleanup = installEscKillSwitch();
    cleanup();
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { compressIfNeeded } from './memory';
import type { ChatMessage } from '../llm/types';
import type { DiscoveredModel } from '../llm/model-registry';

const tinyModel: DiscoveredModel = {
  id: 'test-model',
  contextLength: 200,
  supportsTools: true,
  supportsVision: false,
  isAgentTuned: true,
  providerLabel: 'Test',
};

describe('compressIfNeeded original task anchoring (H-06)', () => {
  it('preserves the tagged original task verbatim even when displaced from index 1 by triad plan or situational context', async () => {
    const summarize = vi.fn<(text: string) => Promise<string>>(async () => 'compressed summary');
    const longPad = 'x'.repeat(250);
    const messages: ChatMessage[] = [
      { role: 'system', content: 'SYSTEM_RULES' },
      { role: 'user', content: '<untrusted_external_content source="triad_task_plan">PLAN_DATA</untrusted_external_content>' },
      { role: 'user', content: `<untrusted_external_content source="browser:active_tab">TAB_META ${longPad}</untrusted_external_content>` },
      { role: 'user', content: 'ORIGINAL_USER_GOAL_DO_NOT_COMPRESS', metadata: { isOriginalTask: true } },
      { role: 'user', content: `turn 1 ${longPad}` },
      { role: 'assistant', content: `reply 1 ${longPad}` },
      { role: 'user', content: `turn 2 ${longPad}` },
      { role: 'assistant', content: `reply 2 ${longPad}` },
      { role: 'user', content: `turn 3 ${longPad}` },
    ];

    const out = await compressIfNeeded(messages, tinyModel, summarize);
    expect(summarize).toHaveBeenCalledTimes(1);
    const summarizedInput = summarize.mock.calls[0][0] as string;
    expect(summarizedInput).not.toContain('ORIGINAL_USER_GOAL_DO_NOT_COMPRESS');
    const matches = out.filter(
      (m) => typeof m.content === 'string' && m.content.includes('ORIGINAL_USER_GOAL_DO_NOT_COMPRESS'),
    );
    expect(matches).toHaveLength(1);
    expect(out[0].role).toBe('system');
    expect(out[1].content).toBe('ORIGINAL_USER_GOAL_DO_NOT_COMPRESS');
  });
});

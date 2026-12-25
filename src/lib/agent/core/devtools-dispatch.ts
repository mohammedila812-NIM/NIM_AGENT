/**
 * DevTools (CDP) & Specialist Delegation Dispatcher
 *
 * Extracted from ToolDispatcher (L-04) so all CDP and specialist calls share
 * a single normalized HITL adapter instead of repeating per-case closures.
 */

import type { ValidatedToolCall } from '../tools';
import type { ToolExecutionContext } from './tool-dispatcher';
import {
  inspectElement,
  readConsole,
  readNetwork,
  readStorage,
  getAxTree,
  editElement,
  editStyles,
  liveEditScript,
  mockRequest,
  runInPage,
  trustedClick,
  trustedType,
  undoDevToolsEdit,
  devToolsStatus,
  devToolsDetach,
} from '../devtools/tools';
import {
  delegateToSpecialist,
  checkSpecialist,
  awaitSpecialist,
  cancelSpecialist,
  rollbackSpecialistEdits,
} from '../specialist/tools';

function buildBooleanHitl(
  cb: ToolExecutionContext['callbacks']['onHITLRequired'],
): ((action: any, reason: string) => Promise<boolean>) | undefined {
  if (!cb) return undefined;
  return async (action: any, reason: string) => {
    const res = await cb(action, reason);
    return typeof res === 'boolean' ? res : Boolean(res?.approved);
  };
}

/**
 * Handles all DevTools (CDP) and Specialist delegation tool calls.
 * Returns `null` when `tool.tool` does not belong to this group.
 */
export async function dispatchDevToolsOrSpecialistTool(
  tool: ValidatedToolCall,
  ctx: ToolExecutionContext,
): Promise<string | null> {
  const onHITLRequired = buildBooleanHitl(ctx.callbacks.onHITLRequired);

  switch (tool.tool) {
    case 'inspect_element': {
      const tabId = await ctx.resolveTabId();
      return inspectElement({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'read_console': {
      const tabId = await ctx.resolveTabId();
      return readConsole({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'read_network': {
      const tabId = await ctx.resolveTabId();
      return readNetwork({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'read_storage': {
      const tabId = await ctx.resolveTabId();
      return readStorage({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'get_ax_tree': {
      const tabId = await ctx.resolveTabId();
      return getAxTree({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'edit_element': {
      const tabId = await ctx.resolveTabId();
      return editElement({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'edit_styles': {
      const tabId = await ctx.resolveTabId();
      return editStyles({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'live_edit_script': {
      const tabId = await ctx.resolveTabId();
      return liveEditScript({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'mock_request': {
      const tabId = await ctx.resolveTabId();
      return mockRequest({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'run_in_page': {
      const tabId = await ctx.resolveTabId();
      return runInPage({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'trusted_click': {
      const tabId = await ctx.resolveTabId();
      return trustedClick({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'trusted_type': {
      const tabId = await ctx.resolveTabId();
      return trustedType({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired }, tool);
    }
    case 'undo_devtools_edit': {
      const tabId = await ctx.resolveTabId();
      return undoDevToolsEdit({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired });
    }
    case 'devtools_status': {
      const tabId = await ctx.resolveTabId();
      return devToolsStatus({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired });
    }
    case 'devtools_detach': {
      const tabId = await ctx.resolveTabId();
      return devToolsDetach({ tabId, isAutonomous: ctx.config.isAutonomous, onHITLRequired });
    }
    case 'delegate_to_specialist': {
      const tabId = await ctx.resolveTabId();
      return delegateToSpecialist(
        {
          taskId: ctx.taskId,
          tabId,
          isAutonomous: ctx.config.isAutonomous,
          onHITLRequired: onHITLRequired
            ? async (details) =>
                onHITLRequired(
                  { tool: 'run_in_page', expression: details.reason } as any,
                  `[Specialist HITL - ${details.actor}]: ${details.reason}`,
                )
            : undefined,
        },
        tool,
      );
    }
    case 'check_specialist':
      return checkSpecialist(tool);
    case 'await_specialist':
      return awaitSpecialist(tool);
    case 'cancel_specialist':
      return cancelSpecialist(tool);
    case 'rollback_specialist_edits':
      return rollbackSpecialistEdits(tool);
    default:
      return null;
  }
}

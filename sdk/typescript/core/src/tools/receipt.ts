export const unexecutedAction = 'Action was not executed.';
export const unknownAction = 'Action outcome unknown. Check before retrying.';
export const completedAction = 'Action completed.';

export const renderReceipt = Symbol('action reply');

export function operationReceipt(output: unknown): string | undefined {
  if (!output || typeof output !== 'object' || !('status' in output)) return;
  switch (output.status) {
    case 'confirmation_required':
      return 'Confirmation required. No action taken.';
    case 'proposed':
      return 'Proposal prepared. No action taken.';
    case 'completed':
      return renderReceipt in output && typeof output[renderReceipt] === 'function'
        ? output[renderReceipt]()
        : completedAction;
  }
}

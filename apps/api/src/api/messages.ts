export const UNKNOWN_VIEWER = 'Account not recognized. Please contact HR.';
export const ACTION_FAILED = 'Bot encountered an error processing your action. Please try again in a few minutes.';

export const UNKNOWN_ACTION = 'This card is invalid or no longer usable.';

export const REPORT_FORBIDDEN = 'You do not have permission to view this report.';
export const OVERVIEW_FORBIDDEN = 'You do not have permission to view the overview.';
export const LOGWORK_FORBIDDEN = "You do not have permission to view this person's logwork.";

/** Các verb mà trang gửi lên. */
export const PHASE1_VERBS = new Set([
  'punch',
  'lateReason',
  'addLogwork',
  'editLogwork',
  'deleteLogwork',
  'editDraft',
  'discardDraft',
  'confirmDraft',
  'confirmDrafts',
  'decide',
  'decideAbsence',
  'reopen',
  'proxy',
]);

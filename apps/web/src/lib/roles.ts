import type { Role } from '@hr-portal/contract';

/** Admin và CEO có cùng quyền thao tác (ADR 0012); khớp `hasAdminRights` của API. */
export const hasAdminRights = (role: Role | undefined): boolean => role === 'Admin' || role === 'CEO';

import type { LocalDate } from '../time.js';

export type LeaveType = 'P' | 'Ô' | 'KL';
export type LeaveHalf = 'FULL_DAY' | 'MORNING' | 'AFTERNOON';

/** Một item của `HR_Leaves`. */
export interface Leave {
  id: string;
  personnelId: string;
  date: LocalDate;
  type: LeaveType;
  half: LeaveHalf;
}

/** Một item của `HR_Holidays`. */
export interface Holiday {
  id: string;
  date: LocalDate;
  name: string;
}

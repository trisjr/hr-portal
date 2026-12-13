import { createReferenceData, type ReferenceDataDeps } from '../../jobs/reference-data.js';
import type { ReferenceDataWriter } from '../ports/reference-data.js';
import { InMemoryEmployeeWriter } from './in-memory-employee-writer.js';
import type { InMemoryRepos } from './in-memory-repos.js';

/** `createReferenceData` thật trên repo trong bộ nhớ; làm mới cache là no-op vì đọc thẳng repo, không qua cache. */
export function createInMemoryReferenceData(
  deps: Omit<ReferenceDataDeps, 'hrWriter' | 'holidayWriter' | 'swapWorkdayWriter' | 'units' | 'refreshCache'>,
  repos: Pick<InMemoryRepos, 'employees' | 'holidays' | 'swapWorkdays' | 'units'>,
): ReferenceDataWriter {
  return createReferenceData({
    ...deps,
    hrWriter: new InMemoryEmployeeWriter(repos.employees),
    holidayWriter: repos.holidays,
    swapWorkdayWriter: repos.swapWorkdays,
    units: repos.units,
    refreshCache: () => Promise.resolve(),
  });
}

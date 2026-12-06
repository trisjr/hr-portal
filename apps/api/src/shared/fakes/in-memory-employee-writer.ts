import type { Employee } from '../model/employee.js';
import type { HrDataWriter } from '../ports/hr-writer.js';
import type { InMemoryEmployeeRepo } from './in-memory-repos.js';

/** `upsertEmployee` của `PgHrDataWriter` trên `InMemoryEmployeeRepo`: cùng khóa `personnelId`, cùng lỗi email và tên ngắn trùng. */
export class InMemoryEmployeeWriter implements Pick<HrDataWriter, 'upsertEmployee'> {
  constructor(private readonly repo: InMemoryEmployeeRepo) {}

  async upsertEmployee(e: Omit<Employee, 'id'>): Promise<Employee> {
    const all = await this.repo.list();
    const owner = all.find((x) => x.email.toLowerCase() === e.email.toLowerCase() && x.personnelId !== e.personnelId);
    if (owner) throw new Error(`Email đã thuộc về ${owner.personnelId}`);
    const short = e.shortName?.toLowerCase();
    const holder = all.find((x) => short !== undefined && x.shortName?.toLowerCase() === short && x.personnelId !== e.personnelId);
    if (holder) throw new Error(`Tên ngắn đã thuộc về ${holder.personnelId}`);
    const current = all.find((x) => x.personnelId === e.personnelId);
    if (current === undefined) return this.repo.seed([e])[0]!;
    this.repo.update(current.id, e);
    return { ...e, id: current.id };
  }
}

import { describe, expect, test } from 'vitest';
import type { Employee } from '../../shared/model/employee.js';
import { keepExistingFields, parseEmployees, parseHolidayDates, parseHolidays, parseLeaves } from './hr-csv.js';

/** Danh mục Unit của các ca test: Dev đang dùng, Old đã ngừng dùng. */
const UNITS = [
  { id: '1', name: 'Dev', active: true, clickUpFolderId: null },
  { id: '2', name: 'Old', active: false, clickUpFolderId: null },
];

const EMP_HEADER =
  'PersonnelID,FullName,Email,Unit,Role,AttendanceRequired,LogworkRequired,Active,StartDate,EndDate,UnitHistory,ShortName';

describe('parseEmployees', () => {
  test('đủ cột và chỉ có cột bắt buộc', () => {
    const full = [
      EMP_HEADER,
      'TNM001,Nguyễn An,an@tenomad.com,Dev,Head,không,FALSE,có,2026-01-05,2026-12-31,"Dev, QA",An.N',
    ].join('\n');
    expect(parseEmployees(full, UNITS)).toEqual({
      rows: [
        {
          personnelId: 'TNM001',
          fullName: 'Nguyễn An',
          email: 'an@tenomad.com',
          unit: { id: '1', name: 'Dev' },
          role: 'Head',
          attendanceRequired: false,
          logworkRequired: false,
          active: true,
          startDate: '2026-01-05',
          endDate: '2026-12-31',
          unitHistory: 'Dev, QA',
          shortName: 'An.N',
          clickUpSyncEnabled: false,
        },
      ],
      errors: [],
    });

    const minimal = ['PersonnelID,FullName,Email,Role,StartDate', 'TNM002,Trần Bình,binh@tenomad.com,Member,2026-02-01'].join(
      '\n',
    );
    expect(parseEmployees(minimal, UNITS)).toEqual({
      rows: [
        {
          personnelId: 'TNM002',
          fullName: 'Trần Bình',
          email: 'binh@tenomad.com',
          unit: null,
          role: 'Member',
          attendanceRequired: true,
          logworkRequired: true,
          active: true,
          startDate: '2026-02-01',
          endDate: null,
          unitHistory: null,
          shortName: null,
          clickUpSyncEnabled: false,
        },
      ],
      errors: [],
    });
  });

  test('Unit theo tên trong danh mục, không phân biệt hoa thường; tên lạ hoặc Unit ngừng dùng là lỗi theo dòng', () => {
    const text = [
      'PersonnelID,FullName,Email,Unit,Role,StartDate',
      'TNM001,An,an@tenomad.com,dev,Member,2026-01-01',
      'TNM002,Bình,binh@tenomad.com,Moon,Member,2026-01-01',
      'TNM003,Chi,chi@tenomad.com,Old,Member,2026-01-01',
    ].join('\n');
    const r = parseEmployees(text, UNITS);
    expect(r.rows.map((e) => e.unit)).toEqual([{ id: '1', name: 'Dev' }]);
    expect(r.errors).toEqual(['3: Unit "Moon" không có trong danh mục', '4: Unit "Old" đã ngừng dùng']);
  });

  test('chưa có danh mục (null): không tra Unit', () => {
    const r = parseEmployees('PersonnelID,FullName,Email,Unit,Role,StartDate\nTNM001,An,an@tenomad.com,Moon,Member,2026-01-01', null);
    expect(r.errors).toEqual([]);
    expect(r.rows[0]!.unit).toBeNull();
  });

  test('file cũ còn cột ClickUpUserId: vẫn nhập, cột đó bị bỏ qua', () => {
    const text = [
      'PersonnelID,FullName,Email,Role,ClickUpUserId,LogworkRequired,StartDate',
      'TNM003,Lê Chi,chi@tenomad.com,Member,123,FALSE,2026-03-01',
    ].join('\n');
    const r = parseEmployees(text, UNITS);
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).not.toHaveProperty('clickUpUserId');
    expect(r.rows[0]).toMatchObject({ personnelId: 'TNM003', logworkRequired: false });
  });

  test('boolean nhận true/false/có/không/1/0 không phân biệt hoa thường', () => {
    const text = [
      'PersonnelID,FullName,Email,Role,StartDate,Active',
      'A1,A,a1@x.com,Member,2026-01-01,TRUE',
      'A2,A,a2@x.com,Member,2026-01-01,Có',
      'A3,A,a3@x.com,Member,2026-01-01,1',
      'A4,A,a4@x.com,Member,2026-01-01,False',
      'A5,A,a5@x.com,Member,2026-01-01,KHÔNG',
      'A6,A,a6@x.com,Member,2026-01-01,0',
    ].join('\n');
    const r = parseEmployees(text, UNITS);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((e) => e.active)).toEqual([true, true, true, false, false, false]);
  });

  test('mỗi lỗi một dòng nêu số dòng, liệt kê hết', () => {
    const text = [
      'PersonnelID,FullName,Email,Role,StartDate,Active',
      'B1,B,b1@x.com,Boss,2026-01-01,',
      'B2,B,khong-co-a-cong,Member,2026-01-01,',
      'B3,B,b3@x.com,Member,07/12/2026,',
      ',B,b4@x.com,Member,2026-01-01,',
      'B5,B,b5@x.com,Member,2026-01-01,',
      'B5,B,b6@x.com,Member,2026-01-01,',
      'B7,B,b7@x.com,Member,2026-01-01,maybe',
    ].join('\n');
    const r = parseEmployees(text, UNITS);
    expect(r.rows.map((e) => e.personnelId)).toEqual(['B5']);
    expect(r.errors).toHaveLength(6);
    expect(r.errors[0]).toMatch(/^2: Role /);
    expect(r.errors[1]).toMatch(/^3: Email /);
    expect(r.errors[2]).toMatch(/^4: StartDate /);
    expect(r.errors[3]).toMatch(/^5: PersonnelID /);
    expect(r.errors[4]).toMatch(/^7: PersonnelID .*trùng/);
    expect(r.errors[5]).toMatch(/^8: Active /);
  });

  test('trùng Email trong cùng file (không phân biệt hoa thường)', () => {
    const text = ['PersonnelID,FullName,Email,Role,StartDate', 'E1,E,e@x.com,Member,2026-01-01', 'E2,E,E@X.com,Member,2026-01-01'].join(
      '\n',
    );
    expect(parseEmployees(text, UNITS).errors).toEqual([expect.stringMatching(/^3: Email .*trùng với dòng 2/)]);
  });

  test('một hàng sai nhiều ô thì báo đủ từng ô', () => {
    const r = parseEmployees('PersonnelID,FullName,Email,Role,StartDate\nX1,X,khong-email,Boss,07/12/2026', UNITS);
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([
      expect.stringMatching(/^2: Email /),
      expect.stringMatching(/^2: Role /),
      expect.stringMatching(/^2: StartDate /),
    ]);
  });

  test('thiếu cột tiêu đề bắt buộc', () => {
    const r = parseEmployees('PersonnelID,FullName,Role,StartDate\nC1,C,Member,2026-01-01', UNITS);
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([expect.stringMatching(/^1: Email /)]);
  });

  test('số dòng là số hàng của bảng (như Excel), ô xuống dòng không làm lệch', () => {
    const text = ['PersonnelID,FullName,Email,Role,StartDate', 'D1,"D\nE",d1@x.com,Member,2026-01-01', 'D2,D,d2@x.com,Boss,2026-01-01'].join(
      '\n',
    );
    expect(parseEmployees(text, UNITS).errors).toEqual([expect.stringMatching(/^3: Role /)]);
  });
});

describe('parseLeaves', () => {
  test('hợp lệ: Half trong sổ nghỉ phép vẫn là Cả ngày / Sáng / Chiều, đọc thành FULL_DAY / MORNING / AFTERNOON', () => {
    const r = parseLeaves('PersonnelID,Date,Type,Half\nTNM001,2026-12-08,P,Cả ngày\nTNM001,2026-12-09,Ô,Sáng\nTNM001,2026-12-10,KL,Chiều');
    expect(r).toEqual({
      rows: [
        { personnelId: 'TNM001', date: '2026-12-08', type: 'P', half: 'FULL_DAY' },
        { personnelId: 'TNM001', date: '2026-12-09', type: 'Ô', half: 'MORNING' },
        { personnelId: 'TNM001', date: '2026-12-10', type: 'KL', half: 'AFTERNOON' },
      ],
      errors: [],
    });
  });

  test('Type X và Half Tối mỗi cái một dòng lỗi', () => {
    const r = parseLeaves('PersonnelID,Date,Type,Half\nTNM001,2026-12-08,X,Cả ngày\nTNM001,2026-12-09,P,Tối');
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(2);
    expect(r.errors[0]).toMatch(/^2: Type /);
    expect(r.errors[1]).toMatch(/^3: Half /);
  });

  test('thiếu cột tiêu đề', () => {
    expect(parseLeaves('PersonnelID,Date,Type\nTNM001,2026-12-08,P').errors).toEqual([
      expect.stringMatching(/^1: Half /),
    ]);
  });
});

describe('parseHolidays', () => {
  test('hợp lệ và ngày sai', () => {
    expect(parseHolidays('Date,Name\n2026-12-25,Giáng sinh')).toEqual({
      rows: [{ date: '2026-12-25', name: 'Giáng sinh' }],
      errors: [],
    });
    expect(parseHolidays('Date,Name\n2026-02-30,Sai').errors).toEqual([expect.stringMatching(/^2: Date /)]);
  });
});

describe('parseHolidayDates', () => {
  test('chỉ có cột Date', () => {
    expect(parseHolidayDates('Date\n2026-12-25\n2027-01-01')).toEqual({
      rows: ['2026-12-25', '2027-01-01'],
      errors: [],
    });
  });

  test('ngày sai định dạng nêu số dòng', () => {
    expect(parseHolidayDates('Date\n2026-12-25\n25/12/2026')).toEqual({
      rows: ['2026-12-25'],
      errors: [expect.stringMatching(/^3: Date /)],
    });
  });
});

describe('keepExistingFields (import:hr)', () => {
  /** TNM001 đã có trong DB, có tên ngắn và đã bật Sync ClickUp. */
  const EXISTING: Employee[] = [
    {
      id: '7',
      personnelId: 'TNM001',
      fullName: 'Nguyễn An',
      email: 'an@tenomad.com',
      unit: null,
      role: 'Member',
      attendanceRequired: true,
      logworkRequired: true,
      active: true,
      startDate: '2026-01-05' as Employee['startDate'],
      endDate: null,
      unitHistory: null,
      shortName: 'An.N',
      clickUpSyncEnabled: true,
    },
  ];
  const rowsOf = (text: string) => parseEmployees(text, null).rows;

  test('file không có cột ShortName: người đã có giữ tên ngắn và Sync ClickUp', () => {
    const text = ['PersonnelID,FullName,Email,Role,StartDate', 'TNM001,Nguyễn An Mới,an@tenomad.com,Member,2026-01-05'].join('\n');
    expect(keepExistingFields(text, rowsOf(text), EXISTING)).toEqual([
      expect.objectContaining({ personnelId: 'TNM001', fullName: 'Nguyễn An Mới', shortName: 'An.N', clickUpSyncEnabled: true }),
    ]);
  });

  test('cột ShortName có mặt: ô trống xóa tên ngắn, ô có giá trị thay tên ngắn; Sync ClickUp vẫn giữ', () => {
    const text = ['PersonnelID,FullName,Email,Role,StartDate,ShortName', 'TNM001,Nguyễn An,an@tenomad.com,Member,2026-01-05,'].join('\n');
    expect(keepExistingFields(text, rowsOf(text), EXISTING)).toEqual([
      expect.objectContaining({ personnelId: 'TNM001', shortName: null, clickUpSyncEnabled: true }),
    ]);
    const renamed = ['PersonnelID,FullName,Email,Role,StartDate,ShortName', 'TNM001,Nguyễn An,an@tenomad.com,Member,2026-01-05,AnN'].join('\n');
    expect(keepExistingFields(renamed, rowsOf(renamed), EXISTING)).toEqual([
      expect.objectContaining({ personnelId: 'TNM001', shortName: 'AnN', clickUpSyncEnabled: true }),
    ]);
  });

  test('người mới: giữ giá trị trong file, Sync ClickUp tắt', () => {
    const text = ['PersonnelID,FullName,Email,Role,StartDate', 'TNM002,Trần Bình,binh@tenomad.com,Member,2026-02-01'].join('\n');
    expect(keepExistingFields(text, rowsOf(text), EXISTING)).toEqual([
      expect.objectContaining({ personnelId: 'TNM002', shortName: null, clickUpSyncEnabled: false }),
    ]);
  });
});

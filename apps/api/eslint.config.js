import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const realTimeBan = [
  'error',
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'Lấy giờ hiện tại qua Clock hoặc tham số now, không dùng new Date().',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'Lấy giờ hiện tại qua Clock hoặc tham số now, không dùng Date.now().',
  },
];

const openStatusBan = {
  selector: "BinaryExpression[operator=/^[!=]==$/] > Literal[value='Chờ duyệt']",
  message: "Đơn còn mở gồm cả 'Tạm hoãn': dùng isOpenRequest thay vì so với 'Chờ duyệt'.",
};

// Domain là hàm thuần: chỉ import trong domain và shared, không I/O, không thư viện ngoài.
const domainImports = {
  patterns: [
    { regex: '^\\.\\./(?!shared/)', message: 'Domain chỉ import từ domain và shared.' },
    { regex: '^(?!\\.)', message: 'Domain là hàm thuần, không import thư viện ngoài hay node:*.' },
  ],
};

// Báo cáo và xuất công đọc kết quả tính công qua port AttendanceRules, không gọi hay chép lại domain.
const noDomainImports = {
  patterns: [{ regex: '/domain/', message: 'Lấy kết quả tính công qua shared/ports/attendance-rules, không import domain.' }],
};

// API và site gọi hub qua port shared/ports/events, không import thẳng phần cài đặt trong realtime/.
const noRealtimeImports = {
  patterns: [{ regex: '/realtime/', message: 'Dùng port trong shared/ports/events, không import realtime/.' }],
};

export default tseslint.config(
  { ignores: ['node_modules', 'dist', '.spike'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/shared/clock.ts', 'src/shared/model/request.ts'],
    rules: { 'no-restricted-syntax': [...realTimeBan, openStatusBan] },
  },
  {
    files: ['src/shared/model/request.ts'],
    rules: { 'no-restricted-syntax': realTimeBan },
  },
  {
    files: ['src/domain/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-imports': ['error', domainImports] },
  },
  {
    files: ['src/reports/**/*.ts', 'src/export/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-imports': ['error', noDomainImports] },
  },
  {
    files: ['src/api/**/*.ts', 'src/site/**/*.ts'],
    ignores: ['**/*.test.ts', '**/testing.ts'],
    rules: { 'no-restricted-imports': ['error', noRealtimeImports] },
  },
);

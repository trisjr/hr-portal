import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules', 'dist'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  reactHooks.configs.flat.recommended,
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
    // Chữ hiện trên UI viết tiếng Anh; giá trị domain là mã (`MORNING`, `ACCEPTED`, mã HR như `Ô`), chỉ dùng để so sánh và tra nhãn.
    // Dữ liệu mẫu của test và trang dev (`src/testing`) không phải chữ của UI.
    files: ['src/**/*.tsx', 'src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', 'src/dev/**', 'src/testing/**'],
    rules: {
      'no-restricted-syntax': ['error', ...uiCopySelectors()],
    },
  },
);

function uiCopySelectors() {
  const vi = '[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]';
  const message = 'UI copy is English; map Vietnamese domain values through a label in src/lib/labels.ts.';
  return [
    `JSXText[value=/${vi}/]`,
    `JSXAttribute > Literal[value=/${vi}/]`,
    `JSXExpressionContainer > Literal[value=/${vi}/]`,
    `JSXExpressionContainer > TemplateLiteral > TemplateElement[value.raw=/${vi}/]`,
    `Property[key.name=/^(label|title|description|placeholder|hint)$/] > Literal[value=/${vi}/]`,
  ].map((selector) => ({ selector, message }));
}

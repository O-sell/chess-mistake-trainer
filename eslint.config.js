import tseslint from 'typescript-eslint'
export default tseslint.config({ ignores: ['dist', 'public', 'scripts'] }, ...tseslint.configs.recommended)

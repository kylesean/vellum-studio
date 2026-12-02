// ESLint exists here for exactly ONE rule: no-floating-promises.
//
// `tsc --strict` plus the `audit` gates already cover what a conventional ESLint
// setup would catch (unused locals, unused params, type errors), and Prettier is
// deliberately absent — the codebase is single-contributor and consistently
// formatted. Adding a full rule set would be maintenance cost for no signal.
//
// no-floating-promises is the exception because it catches a class of bug nothing
// else does: an async write/exec whose rejection is silently dropped. In a pipeline
// that writes episode files and shells out to ffmpeg, that is a real failure mode.
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      '.venv/**',
      'outputs/**',
      '.cache/**',
      '.codegraph/**',
      'engine/src/episodes.generated.ts',
      'episodes/*/assets.generated.ts',
      'episodes/*/timing.generated.ts',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
    },
  },
);

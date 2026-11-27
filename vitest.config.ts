import { defineWorkersConfig, readD1Migrations } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    test: {
      setupFiles: ['./test/apply-migrations.ts'],
      poolOptions: {
        workers: {
          singleWorker: true,
          wrangler: { configPath: './wrangler.toml' },
          miniflare: {
            bindings: {
              TEST_MIGRATIONS: migrations,
              JWT_SECRET: 'test-secret-that-is-long-enough-for-hmac',
              ALLOWED_ORIGINS: 'http://localhost:5173,https://al-nebras.xyz.ci',
              AI_FALLBACK_URL: 'https://fallback.example.workers.dev',
              AI_FALLBACK_MODEL: '@cf/qwen/qwen3-30b-a3b-fp8',
            },
          },
        },
      },
    },
  };
});

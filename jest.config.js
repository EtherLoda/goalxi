/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: 'api',
      rootDir: './api',
    },
    {
      displayName: 'engine',
      rootDir: './engine',
    },
    {
      displayName: 'database',
      rootDir: './libs/database',
    },
    {
      displayName: 'orchestrator',
      rootDir: './orchestrator',
    },
  ],
};

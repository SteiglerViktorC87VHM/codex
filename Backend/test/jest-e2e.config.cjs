const { jest } = require('../package.json');

module.exports = {
  ...jest,
  rootDir: '..',
  testRegex: '/test/.*\\.e2e-spec\\.ts$',
  moduleNameMapper: { '^src/(.*)$': '<rootDir>/src/$1' },
};

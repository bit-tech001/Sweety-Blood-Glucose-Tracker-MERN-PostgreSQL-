import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// React Testing Library auto-cleanup only works with test globals enabled,
// which this project does not use — clean up manually after every test.
afterEach(() => {
  cleanup();
});

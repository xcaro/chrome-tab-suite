import { register } from 'tsx/esm/api';

// Node tests and the benchmark use Chrome mocks. The Firefox suite registers its own target.
register({ tsconfig: 'tsconfig.chrome.json' });

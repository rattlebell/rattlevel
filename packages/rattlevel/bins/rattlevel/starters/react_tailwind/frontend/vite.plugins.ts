import react from '@vitejs/plugin-react';

import { tailwind } from './vite.tailwind.ts';

export const plugins = [react(), tailwind];

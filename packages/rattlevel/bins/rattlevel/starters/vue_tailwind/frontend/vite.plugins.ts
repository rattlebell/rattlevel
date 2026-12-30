import vue from '@vitejs/plugin-vue';

import { tailwind } from './vite.tailwind.ts';

export const plugins = [vue(), tailwind];

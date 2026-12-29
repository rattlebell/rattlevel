import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

// Tailwind has Vite watch the files that it found when it last ran, and no new one. So here each new file builds the
// stylesheet anew. The templates stand outside the folder that Vite watches by itself.
const newFiles: Plugin = {
  name: 'new-files-for-tailwind',
  configureServer(server) {
    server.watcher.add(`${server.config.root}/../views`);
  },
  hotUpdate({ type, modules, server }) {
    if (type !== 'create') {
      return;
    }

    const stylesheets = this.environment.moduleGraph.getModulesByFile(`${server.config.root}/src/site.css`);

    return [...modules, ...(stylesheets ?? [])];
  },
};

export const tailwind = [tailwindcss(), newFiles];

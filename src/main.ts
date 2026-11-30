import { createBoardStore } from './application/index.ts';
import {
  createIdbWorkspaceRepository,
  createLocalStoragePreferences,
  createLocalStorageThemeRepository,
  createSeedWorkspace,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
  labelColorForName,
} from './infrastructure/index.ts';
import { App } from './ui/App.ts';
import './ui/styles/index.css';

// Composition root: the only place where concrete infrastructure meets the application.
const root = document.querySelector<HTMLDivElement>('#app');
if (!root) {
  throw new Error('No se encontró el elemento #app');
}
const mountPoint = root;

async function main(): Promise<void> {
  const clock = (): string => new Date().toISOString();
  // randomUUID only exists in secure contexts (https/localhost); fall back to getRandomValues elsewhere.
  const newId = (): string =>
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
  const persistence = createIdbWorkspaceRepository({ clock, newId });
  const loaded = await persistence.load();

  const store = createBoardStore({
    workspace: loaded.workspace,
    startupWarning: loaded.warning,
    persistence,
    themes: createLocalStorageThemeRepository(),
    preferences: createLocalStoragePreferences(),
    serializer: { serialize: exportWorkspaceToJson, deserialize: importWorkspaceFromJson },
    createDemo: createSeedWorkspace,
    labelColor: labelColorForName,
    clock,
    newId,
  });

  mountPoint.replaceChildren(App(store));
}

void main();

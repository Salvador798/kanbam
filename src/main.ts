import { createBoardStore } from './stores/index.ts';
import { labelColorForName } from './domain/index.ts';
import {
  createMemoryWorkspaceRepository,
  createLocalStoragePreferences,
  createLocalStorageThemeRepository,
  createSeedWorkspace,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
} from './services/index.ts';
import { App } from './app/App.ts';
import './styles/index.css';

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
  // Temporary in-memory repository seeded with the demo workspace.
  const persistence = createMemoryWorkspaceRepository({
    initial: createSeedWorkspace({ now: clock(), newId }, new Date()),
  });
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

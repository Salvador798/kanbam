import { createBoardStore, loadWorkspace } from './stores/index.ts';
import {
  createSeedWorkspace,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
  labelColorForName,
} from './domain/index.ts';
import {
  createLocalStoragePreferences,
  createLocalStorageSidebarPreference,
  createLocalStorageThemeRepository,
  createSupabaseAuthService,
  createSupabaseClient,
  createSupabaseWorkspaceRepository,
} from './services/index.ts';
import { bootstrap } from './app/bootstrap.ts';
import './styles/index.css';

// Composition root: the only place where concrete infrastructure meets the application.
const root = document.querySelector<HTMLDivElement>('#app');
if (!root) {
  throw new Error('No se encontró el elemento #app');
}

const clock = (): string => new Date().toISOString();
// randomUUID only exists in secure contexts (https/localhost); fall back to getRandomValues elsewhere.
const newId = (): string =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');

const client = createSupabaseClient();

bootstrap({
  root,
  themes: createLocalStorageThemeRepository(),
  sidebar: createLocalStorageSidebarPreference(),
  auth: client === null ? null : createSupabaseAuthService(client),
  openWorkspace: async (user) => {
    if (client === null) throw new Error('Falta la configuración de Supabase.');
    const persistence = createSupabaseWorkspaceRepository({ client, userId: user.id });
    const preferences = createLocalStoragePreferences(undefined, user.id);
    const loaded = await loadWorkspace({ persistence, preferences, createDemo: createSeedWorkspace, clock, newId });
    return createBoardStore({
      workspace: loaded.workspace,
      startupWarning: loaded.warning,
      persistence,
      themes: createLocalStorageThemeRepository(),
      preferences,
      serializer: { serialize: exportWorkspaceToJson, deserialize: importWorkspaceFromJson },
      createDemo: createSeedWorkspace,
      labelColor: labelColorForName,
      clock,
      newId,
    });
  },
});

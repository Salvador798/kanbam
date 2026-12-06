import { createBoardStore } from './stores/index.ts';
import { labelColorForName } from './domain/index.ts';
import {
  createLocalStoragePreferences,
  createLocalStorageThemeRepository,
  createSeedWorkspace,
  createSupabaseAuthService,
  createSupabaseClient,
  createSupabaseWorkspaceRepository,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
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
  auth: client === null ? null : createSupabaseAuthService(client),
  openWorkspace: async (user) => {
    if (client === null) throw new Error('Falta la configuración de Supabase.');
    const persistence = createSupabaseWorkspaceRepository({ client, userId: user.id, clock, newId });
    const loaded = await persistence.load();
    return createBoardStore({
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
  },
});

-- Kanbam sample data (Supabase / Postgres).
-- Adds two example boards with tasks, labels, subtasks, comments and history
-- (Lanzamiento web: 9 tasks, 24 events; Personal: 4 tasks, 7 events) to ONE existing account, so you can try the board, list, calendar and metrics views.
--
-- How to apply:
--   1. Run schema.sql first and create the account in the app (sign up and confirm the email).
--   2. Supabase dashboard -> SQL Editor -> New query -> paste this file.
--   3. Run. With a single account nothing needs editing; with several, set v_email below first.
-- Re-running is safe: rows that already exist are skipped (ids start with "sample-").
-- To remove the sample data later:
--   delete from public.kanbam_boards where id like 'sample-%';   -- events are deleted by cascade
--
-- Board data is generated from the app's own domain types and checked with its validators,
-- so the app loads it as-is. Do not edit the JSON by hand unless you keep that shape.

do $$
declare
  v_email    text := '';  -- leave empty to use the only account; set an email when there are several
  v_user     uuid;
  v_users    integer;
  v_position integer;
begin
  if to_regclass('public.kanbam_boards') is null or to_regclass('public.kanbam_board_events') is null then
    raise exception 'The kanbam tables do not exist yet: run schema.sql first, then this script.';
  end if;

  if v_email = '' then
    select count(*) into v_users from auth.users;
    if v_users = 0 then
      raise exception 'There are no accounts yet: sign up in the app first, then run this script.';
    elsif v_users > 1 then
      raise exception 'There are % accounts: set v_email to the one that should get the sample data.', v_users;
    end if;
    select u.id, u.email into v_user, v_email from auth.users u;
  else
    select u.id into v_user from auth.users u where lower(u.email) = lower(v_email);
    if v_user is null then
      raise exception 'No user with email %: sign up in the app first, then run this script.', v_email;
    end if;
  end if;

  select coalesce(max(b.position), -1) + 1 into v_position
  from public.kanbam_boards b where b.user_id = v_user;

  insert into public.kanbam_boards (user_id, id, name, data, rev, position)
  select v_user, s.id, s.name, s.data, 0, v_position + s.idx
  from (values
    ('sample-web-launch', 'Lanzamiento web', $json${"columns":[{"id":"sample-web-launch-col-1","title":"Por hacer","wipLimit":null,"isDone":false},{"id":"sample-web-launch-col-2","title":"En progreso","wipLimit":3,"isDone":false},{"id":"sample-web-launch-col-3","title":"En revisión","wipLimit":2,"isDone":false},{"id":"sample-web-launch-col-4","title":"Completado","wipLimit":null,"isDone":true}],"labels":[{"id":"sample-web-launch-label-1","name":"Frontend","color":"purple"},{"id":"sample-web-launch-label-2","name":"Backend","color":"blue"},{"id":"sample-web-launch-label-3","name":"Diseño","color":"red"},{"id":"sample-web-launch-label-4","name":"Bug","color":"orange"},{"id":"sample-web-launch-label-5","name":"Contenido","color":"yellow"}],"tasks":[{"id":"sample-web-launch-task-landing","title":"Maquetar la landing page","description":"Hero, beneficios, precios y pie de página responsive.","columnId":"sample-web-launch-col-2","order":0,"priority":"high","labelIds":["sample-web-launch-label-1","sample-web-launch-label-3"],"dueDate":"2026-12-08","startDate":null,"estimate":8,"blocked":null,"archivedAt":null,"subtasks":[{"id":"sample-web-launch-task-landing-sub-1","title":"Hero con llamada a la acción","completed":true},{"id":"sample-web-launch-task-landing-sub-2","title":"Sección de precios","completed":false},{"id":"sample-web-launch-task-landing-sub-3","title":"Versión móvil","completed":false}],"comments":[{"id":"sample-web-launch-task-landing-comment-1","body":"Usar la paleta aprobada en Figma.","createdAt":"2026-11-22T16:00:00.000Z","updatedAt":"2026-11-22T16:00:00.000Z"}],"createdAt":"2026-11-21T10:00:00.000Z","updatedAt":"2026-11-22T16:00:00.000Z"},{"id":"sample-web-launch-task-auth","title":"Configurar login con Supabase","description":"Registro e inicio de sesión con email y contraseña.","columnId":"sample-web-launch-col-4","order":0,"priority":"high","labelIds":["sample-web-launch-label-2"],"dueDate":null,"startDate":null,"estimate":5,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[{"id":"sample-web-launch-task-auth-comment-1","body":"Probado con confirmación de email activada.","createdAt":"2026-11-18T16:00:00.000Z","updatedAt":"2026-11-18T16:00:00.000Z"}],"createdAt":"2026-11-17T10:00:00.000Z","updatedAt":"2026-11-18T16:00:00.000Z"},{"id":"sample-web-launch-task-contact","title":"Formulario de contacto","description":"Validación en el cliente y envío al correo del equipo.","columnId":"sample-web-launch-col-1","order":0,"priority":"medium","labelIds":["sample-web-launch-label-1","sample-web-launch-label-2"],"dueDate":"2026-12-15","startDate":null,"estimate":3,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-11-29T10:00:00.000Z","updatedAt":"2026-11-29T10:00:00.000Z"},{"id":"sample-web-launch-task-seo","title":"Metadatos y SEO básico","description":"Títulos, descripciones, Open Graph y sitemap.","columnId":"sample-web-launch-col-1","order":1,"priority":"low","labelIds":["sample-web-launch-label-5"],"dueDate":"2026-12-19","startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-12-01T10:00:00.000Z","updatedAt":"2026-12-01T10:00:00.000Z"},{"id":"sample-web-launch-task-copy","title":"Redactar textos de la home","description":"Tono cercano, máximo dos líneas por bloque.","columnId":"sample-web-launch-col-3","order":0,"priority":"medium","labelIds":["sample-web-launch-label-5"],"dueDate":"2026-12-06","startDate":null,"estimate":2,"blocked":null,"archivedAt":null,"subtasks":[{"id":"sample-web-launch-task-copy-sub-1","title":"Titular principal","completed":true},{"id":"sample-web-launch-task-copy-sub-2","title":"Beneficios","completed":true},{"id":"sample-web-launch-task-copy-sub-3","title":"Preguntas frecuentes","completed":false}],"comments":[],"createdAt":"2026-11-23T10:00:00.000Z","updatedAt":"2026-11-23T10:00:00.000Z"},{"id":"sample-web-launch-task-menu-bug","title":"El menú móvil no se cierra","description":"Al tocar un enlace el menú queda abierto en iOS.","columnId":"sample-web-launch-col-2","order":1,"priority":"high","labelIds":["sample-web-launch-label-4","sample-web-launch-label-1"],"dueDate":"2026-12-04","startDate":null,"estimate":null,"blocked":{"reason":"Esperando un dispositivo iOS para reproducirlo","since":"2026-12-04T12:00:00.000Z"},"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-12-02T10:00:00.000Z","updatedAt":"2026-12-02T10:00:00.000Z"},{"id":"sample-web-launch-task-logo","title":"Diseñar el logo","description":"Versión a color y monocromo, en SVG.","columnId":"sample-web-launch-col-4","order":1,"priority":"medium","labelIds":["sample-web-launch-label-3"],"dueDate":null,"startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-11-15T10:00:00.000Z","updatedAt":"2026-11-15T10:00:00.000Z"},{"id":"sample-web-launch-task-domain","title":"Comprar dominio y configurar DNS","description":"Apuntar el dominio al hosting y activar HTTPS.","columnId":"sample-web-launch-col-4","order":2,"priority":"high","labelIds":["sample-web-launch-label-2"],"dueDate":null,"startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-11-16T10:00:00.000Z","updatedAt":"2026-11-16T10:00:00.000Z"},{"id":"sample-web-launch-task-analytics","title":"Integrar analítica sin cookies","description":"Medir visitas respetando la privacidad.","columnId":"sample-web-launch-col-1","order":2,"priority":"low","labelIds":["sample-web-launch-label-2"],"dueDate":null,"startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-12-03T10:00:00.000Z","updatedAt":"2026-12-03T10:00:00.000Z"}],"templates":[],"createdAt":"2026-11-14T09:00:00.000Z","updatedAt":"2026-12-05T09:00:00.000Z","archivedAt":null}$json$::jsonb, 0),
    ('sample-personal', 'Personal', $json${"columns":[{"id":"sample-personal-col-1","title":"Pendiente","wipLimit":null,"isDone":false},{"id":"sample-personal-col-2","title":"Haciendo","wipLimit":2,"isDone":false},{"id":"sample-personal-col-3","title":"Hecho","wipLimit":null,"isDone":true}],"labels":[{"id":"sample-personal-label-1","name":"Casa","color":"green"},{"id":"sample-personal-label-2","name":"Estudio","color":"teal"},{"id":"sample-personal-label-3","name":"Salud","color":"orange"}],"tasks":[{"id":"sample-personal-task-course","title":"Terminar el curso de TypeScript","description":"Módulos de genéricos y tipos utilitarios.","columnId":"sample-personal-col-2","order":0,"priority":"medium","labelIds":["sample-personal-label-2"],"dueDate":"2026-12-12","startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[{"id":"sample-personal-task-course-sub-1","title":"Genéricos","completed":true},{"id":"sample-personal-task-course-sub-2","title":"Tipos utilitarios","completed":false},{"id":"sample-personal-task-course-sub-3","title":"Proyecto final","completed":false}],"comments":[],"createdAt":"2026-11-26T10:00:00.000Z","updatedAt":"2026-11-26T10:00:00.000Z"},{"id":"sample-personal-task-gym","title":"Ir al gimnasio 3 veces","description":"Lunes, miércoles y viernes.","columnId":"sample-personal-col-1","order":0,"priority":"low","labelIds":["sample-personal-label-3"],"dueDate":"2026-12-07","startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-11-30T10:00:00.000Z","updatedAt":"2026-11-30T10:00:00.000Z"},{"id":"sample-personal-task-bills","title":"Pagar servicios del mes","description":"Luz, agua e internet.","columnId":"sample-personal-col-3","order":0,"priority":"high","labelIds":["sample-personal-label-1"],"dueDate":null,"startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-11-27T10:00:00.000Z","updatedAt":"2026-11-27T10:00:00.000Z"},{"id":"sample-personal-task-books","title":"Ordenar la biblioteca","description":"Separar los libros para donar.","columnId":"sample-personal-col-1","order":1,"priority":"low","labelIds":["sample-personal-label-1"],"dueDate":null,"startDate":null,"estimate":null,"blocked":null,"archivedAt":null,"subtasks":[],"comments":[],"createdAt":"2026-12-04T10:00:00.000Z","updatedAt":"2026-12-04T10:00:00.000Z"}],"templates":[],"createdAt":"2026-11-25T09:00:00.000Z","updatedAt":"2026-12-05T09:00:00.000Z","archivedAt":null}$json$::jsonb, 1)
  ) as s(id, name, data, idx)
  on conflict (user_id, id) do nothing;

  insert into public.kanbam_board_events (user_id, id, board_id, at, type, origin, data)
  select v_user, e.id, e.board_id, e.at, e.type, e.origin, e.data
  from (values
    ('sample-web-launch-ev-001', 'sample-web-launch', '2026-11-14T09:00:00.000Z'::timestamptz, 'board.created', 'user', $json${}$json$::jsonb),
    ('sample-web-launch-ev-018', 'sample-web-launch', '2026-11-15T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-logo","columnId":"sample-web-launch-col-1","title":"Diseñar el logo"}$json$::jsonb),
    ('sample-web-launch-ev-021', 'sample-web-launch', '2026-11-16T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-domain","columnId":"sample-web-launch-col-1","title":"Comprar dominio y configurar DNS"}$json$::jsonb),
    ('sample-web-launch-ev-005', 'sample-web-launch', '2026-11-17T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-auth","columnId":"sample-web-launch-col-1","title":"Configurar login con Supabase"}$json$::jsonb),
    ('sample-web-launch-ev-009', 'sample-web-launch', '2026-11-18T16:00:00.000Z'::timestamptz, 'task.commented', 'user', $json${"taskId":"sample-web-launch-task-auth","commentId":"sample-web-launch-task-auth-comment-1"}$json$::jsonb),
    ('sample-web-launch-ev-002', 'sample-web-launch', '2026-11-21T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-landing","columnId":"sample-web-launch-col-1","title":"Maquetar la landing page"}$json$::jsonb),
    ('sample-web-launch-ev-006', 'sample-web-launch', '2026-11-21T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-auth","from":"sample-web-launch-col-1","to":"sample-web-launch-col-2"}$json$::jsonb),
    ('sample-web-launch-ev-019', 'sample-web-launch', '2026-11-21T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-logo","from":"sample-web-launch-col-1","to":"sample-web-launch-col-2"}$json$::jsonb),
    ('sample-web-launch-ev-022', 'sample-web-launch', '2026-11-22T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-domain","from":"sample-web-launch-col-1","to":"sample-web-launch-col-2"}$json$::jsonb),
    ('sample-web-launch-ev-004', 'sample-web-launch', '2026-11-22T16:00:00.000Z'::timestamptz, 'task.commented', 'user', $json${"taskId":"sample-web-launch-task-landing","commentId":"sample-web-launch-task-landing-comment-1"}$json$::jsonb),
    ('sample-web-launch-ev-012', 'sample-web-launch', '2026-11-23T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-copy","columnId":"sample-web-launch-col-1","title":"Redactar textos de la home"}$json$::jsonb),
    ('sample-web-launch-ev-007', 'sample-web-launch', '2026-11-25T12:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-auth","from":"sample-web-launch-col-2","to":"sample-web-launch-col-3"}$json$::jsonb),
    ('sample-web-launch-ev-013', 'sample-web-launch', '2026-11-27T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-copy","from":"sample-web-launch-col-1","to":"sample-web-launch-col-2"}$json$::jsonb),
    ('sample-web-launch-ev-020', 'sample-web-launch', '2026-11-27T12:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-logo","from":"sample-web-launch-col-2","to":"sample-web-launch-col-4"}$json$::jsonb),
    ('sample-web-launch-ev-003', 'sample-web-launch', '2026-11-28T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-landing","from":"sample-web-launch-col-1","to":"sample-web-launch-col-2"}$json$::jsonb),
    ('sample-web-launch-ev-023', 'sample-web-launch', '2026-11-28T12:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-domain","from":"sample-web-launch-col-2","to":"sample-web-launch-col-4"}$json$::jsonb),
    ('sample-web-launch-ev-010', 'sample-web-launch', '2026-11-29T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-contact","columnId":"sample-web-launch-col-1","title":"Formulario de contacto"}$json$::jsonb),
    ('sample-web-launch-ev-008', 'sample-web-launch', '2026-11-29T13:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-auth","from":"sample-web-launch-col-3","to":"sample-web-launch-col-4"}$json$::jsonb),
    ('sample-web-launch-ev-011', 'sample-web-launch', '2026-12-01T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-seo","columnId":"sample-web-launch-col-1","title":"Metadatos y SEO básico"}$json$::jsonb),
    ('sample-web-launch-ev-014', 'sample-web-launch', '2026-12-01T12:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-copy","from":"sample-web-launch-col-2","to":"sample-web-launch-col-3"}$json$::jsonb),
    ('sample-web-launch-ev-015', 'sample-web-launch', '2026-12-02T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-menu-bug","columnId":"sample-web-launch-col-1","title":"El menú móvil no se cierra"}$json$::jsonb),
    ('sample-web-launch-ev-024', 'sample-web-launch', '2026-12-03T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-web-launch-task-analytics","columnId":"sample-web-launch-col-1","title":"Integrar analítica sin cookies"}$json$::jsonb),
    ('sample-web-launch-ev-016', 'sample-web-launch', '2026-12-03T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-web-launch-task-menu-bug","from":"sample-web-launch-col-1","to":"sample-web-launch-col-2"}$json$::jsonb),
    ('sample-web-launch-ev-017', 'sample-web-launch', '2026-12-04T12:00:00.000Z'::timestamptz, 'task.blocked', 'user', $json${"taskId":"sample-web-launch-task-menu-bug","reason":"Esperando un dispositivo iOS para reproducirlo"}$json$::jsonb),
    ('sample-personal-ev-001', 'sample-personal', '2026-11-25T09:00:00.000Z'::timestamptz, 'board.created', 'user', $json${}$json$::jsonb),
    ('sample-personal-ev-002', 'sample-personal', '2026-11-26T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-personal-task-course","columnId":"sample-personal-col-1","title":"Terminar el curso de TypeScript"}$json$::jsonb),
    ('sample-personal-ev-005', 'sample-personal', '2026-11-27T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-personal-task-bills","columnId":"sample-personal-col-1","title":"Pagar servicios del mes"}$json$::jsonb),
    ('sample-personal-ev-004', 'sample-personal', '2026-11-30T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-personal-task-gym","columnId":"sample-personal-col-1","title":"Ir al gimnasio 3 veces"}$json$::jsonb),
    ('sample-personal-ev-003', 'sample-personal', '2026-11-30T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-personal-task-course","from":"sample-personal-col-1","to":"sample-personal-col-2"}$json$::jsonb),
    ('sample-personal-ev-006', 'sample-personal', '2026-12-01T11:00:00.000Z'::timestamptz, 'task.moved', 'user', $json${"taskId":"sample-personal-task-bills","from":"sample-personal-col-1","to":"sample-personal-col-3"}$json$::jsonb),
    ('sample-personal-ev-007', 'sample-personal', '2026-12-04T10:00:00.000Z'::timestamptz, 'task.created', 'user', $json${"taskId":"sample-personal-task-books","columnId":"sample-personal-col-1","title":"Ordenar la biblioteca"}$json$::jsonb)
  ) as e(id, board_id, at, type, origin, data)
  where exists (
    select 1 from public.kanbam_boards b where b.user_id = v_user and b.id = e.board_id
  )
  on conflict (user_id, id) do nothing;

  raise notice 'Sample data ready for %', v_email;
end;
$$;

create extension if not exists pgcrypto with schema extensions;

create type public.papel_usuario as enum ('admin', 'funcionario');
create type public.tipo_batida as enum ('ENTRADA', 'SAIDA_ALMOCO', 'VOLTA_ALMOCO', 'SAIDA');
create type public.origem_conexao as enum ('ONLINE', 'OFFLINE_SINCRONIZADO');
create type public.status_registro as enum ('VALIDO', 'ALTERADO', 'PENDENTE_APROVACAO', 'REJEITADO');
create type public.status_ajuste as enum ('PENDENTE', 'APROVADO', 'REJEITADO');

create table public.perfis_usuarios (
  id uuid primary key references auth.users(id),
  nome_completo text not null,
  cpf text not null unique check (cpf ~ '^[0-9]{11}$'),
  cargo text not null default '',
  departamento text not null default '',
  role public.papel_usuario not null default 'funcionario',
  jornada_diaria_minutos integer not null default 480 check (jornada_diaria_minutos > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.registros_ponto (
  id uuid primary key default gen_random_uuid(),
  nsr bigint generated always as identity unique,
  usuario_id uuid not null references public.perfis_usuarios(id),
  tipo_batida public.tipo_batida not null,
  data_hora_servidor timestamptz not null default now(),
  data_hora_dispositivo timestamptz not null,
  fuso_horario text not null,
  latitude numeric check (latitude between -90 and 90),
  longitude numeric check (longitude between -180 and 180),
  precisao_gps_metros numeric check (precisao_gps_metros >= 0),
  endereco_aproximado text,
  foto_selfie_url text,
  ip_publico text,
  user_agent text not null,
  origem_conexao public.origem_conexao not null,
  hash_integridade text not null check (hash_integridade ~ '^[0-9a-f]{64}$'),
  status public.status_registro not null default 'VALIDO',
  observacao text
);
create index registros_usuario_data on public.registros_ponto(usuario_id, data_hora_dispositivo);

create table public.solicitacoes_ajuste (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.perfis_usuarios(id),
  registro_original_id uuid references public.registros_ponto(id),
  tipo_batida public.tipo_batida not null,
  data_hora_solicitada timestamptz not null,
  fuso_horario text not null,
  justificativa text not null check (length(trim(justificativa)) >= 10),
  anexo_path text,
  status public.status_ajuste not null default 'PENDENTE',
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  decidido_por uuid references public.perfis_usuarios(id),
  motivo_decisao text
);

create table public.logs_auditoria (
  id uuid primary key default gen_random_uuid(),
  solicitacao_id uuid not null references public.solicitacoes_ajuste(id),
  admin_id uuid not null references public.perfis_usuarios(id),
  registro_original_id uuid references public.registros_ponto(id),
  registro_novo_id uuid references public.registros_ponto(id),
  acao text not null check (acao in ('APROVADO', 'REJEITADO')),
  motivo text not null,
  data_hora_alteracao timestamptz not null default now()
);

create function public.is_admin() returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from public.perfis_usuarios where id = auth.uid() and role = 'admin' and ativo);
$$;
create function public.is_active_user() returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from public.perfis_usuarios where id = auth.uid() and ativo);
$$;
revoke all on function public.is_admin() from public;
revoke all on function public.is_active_user() from public;
grant execute on function public.is_admin(), public.is_active_user() to authenticated;

create function public.hash_ponto(p_id uuid, p_usuario uuid, p_tipo public.tipo_batida, p_data timestamptz, p_fuso text)
returns text language sql immutable security definer set search_path = pg_catalog, public, extensions, pg_temp as $$
  select encode(extensions.digest(convert_to(
    p_id::text || '|' || p_usuario::text || '|' || p_tipo::text || '|' ||
    floor(extract(epoch from p_data) * 1000)::bigint::text || '|' || p_fuso, 'UTF8'), 'sha256'), 'hex');
$$;
revoke all on function public.hash_ponto(uuid, uuid, public.tipo_batida, timestamptz, text) from public, anon;
grant execute on function public.hash_ponto(uuid, uuid, public.tipo_batida, timestamptz, text) to authenticated;

create function public.proteger_registro() returns trigger language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'Registros não podem ser excluídos'; end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'status') <> (to_jsonb(old) - 'status')
       or old.status <> 'VALIDO' or new.status <> 'ALTERADO' then
      raise exception 'Registro original é imutável';
    end if;
    return new;
  end if;
  if new.hash_integridade <> public.hash_ponto(new.id, new.usuario_id, new.tipo_batida, new.data_hora_dispositivo, new.fuso_horario) then
    raise exception 'Hash não corresponde aos dados do registro';
  end if;
  return new;
end $$;
create trigger proteger_registros before insert or update or delete on public.registros_ponto
for each row execute function public.proteger_registro();

create function public.proteger_log() returns trigger language plpgsql as $$
begin raise exception 'Logs de auditoria são imutáveis'; end $$;
create trigger proteger_logs before update or delete on public.logs_auditoria
for each row execute function public.proteger_log();

alter table public.perfis_usuarios enable row level security;
alter table public.registros_ponto enable row level security;
alter table public.solicitacoes_ajuste enable row level security;
alter table public.logs_auditoria enable row level security;

create policy perfis_leitura on public.perfis_usuarios for select to authenticated
  using (public.is_active_user() and (id = auth.uid() or public.is_admin()));
create policy perfis_admin_atualiza on public.perfis_usuarios for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy registros_leitura on public.registros_ponto for select to authenticated
  using (public.is_active_user() and (usuario_id = auth.uid() or public.is_admin()));
create policy registros_insercao on public.registros_ponto for insert to authenticated
  with check (public.is_active_user() and usuario_id = auth.uid()
    and latitude is not null and longitude is not null and precisao_gps_metros is not null
    and foto_selfie_url = auth.uid()::text || '/' || id::text || '.jpg');
create policy ajustes_leitura on public.solicitacoes_ajuste for select to authenticated
  using (public.is_active_user() and (usuario_id = auth.uid() or public.is_admin()));
create policy ajustes_insercao on public.solicitacoes_ajuste for insert to authenticated
  with check (public.is_active_user() and usuario_id = auth.uid()
    and (registro_original_id is null or exists (
      select 1 from public.registros_ponto r where r.id = registro_original_id and r.usuario_id = auth.uid() and r.status = 'VALIDO'))
    and (anexo_path is null or anexo_path like auth.uid()::text || '/ajustes/%'));
create policy logs_leitura on public.logs_auditoria for select to authenticated using (public.is_admin());

revoke all on public.perfis_usuarios, public.registros_ponto, public.solicitacoes_ajuste, public.logs_auditoria from anon, authenticated;
grant select on public.perfis_usuarios, public.registros_ponto, public.solicitacoes_ajuste, public.logs_auditoria to authenticated;
grant update (nome_completo, cargo, departamento, jornada_diaria_minutos, ativo) on public.perfis_usuarios to authenticated;
grant insert (id, usuario_id, tipo_batida, data_hora_dispositivo, fuso_horario, latitude, longitude,
  precisao_gps_metros, endereco_aproximado, foto_selfie_url, ip_publico, user_agent, origem_conexao, hash_integridade)
  on public.registros_ponto to authenticated;
grant insert (id, usuario_id, registro_original_id, tipo_batida, data_hora_solicitada, fuso_horario, justificativa, anexo_path)
  on public.solicitacoes_ajuste to authenticated;
grant usage, select on sequence public.registros_ponto_nsr_seq to authenticated;

create function public.decidir_ajuste(p_id uuid, p_aprovar boolean, p_motivo text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pedido public.solicitacoes_ajuste%rowtype;
  original public.registros_ponto%rowtype;
  novo_id uuid;
begin
  if not public.is_admin() then raise exception 'Acesso negado'; end if;
  if p_aprovar is null or length(trim(coalesce(p_motivo, ''))) < 10 then
    raise exception 'Informe um motivo com pelo menos 10 caracteres';
  end if;
  select * into pedido from public.solicitacoes_ajuste where id = p_id for update;
  if not found or pedido.status <> 'PENDENTE' then raise exception 'Solicitação não está pendente'; end if;
  if p_aprovar then
    if pedido.registro_original_id is not null then
      select * into original from public.registros_ponto where id = pedido.registro_original_id for update;
      if original.status <> 'VALIDO' then raise exception 'Registro original já foi alterado'; end if;
      update public.registros_ponto set status = 'ALTERADO' where id = original.id;
    end if;
    novo_id := gen_random_uuid();
    insert into public.registros_ponto (id, usuario_id, tipo_batida, data_hora_dispositivo, fuso_horario,
      user_agent, origem_conexao, hash_integridade, observacao)
    values (novo_id, pedido.usuario_id, pedido.tipo_batida, pedido.data_hora_solicitada, pedido.fuso_horario,
      'Ajuste administrativo', 'ONLINE',
      public.hash_ponto(novo_id, pedido.usuario_id, pedido.tipo_batida, pedido.data_hora_solicitada, pedido.fuso_horario),
      'Ajuste aprovado; consulte o registro original e a auditoria.');
  end if;
  update public.solicitacoes_ajuste set status = case when p_aprovar then 'APROVADO'::public.status_ajuste else 'REJEITADO'::public.status_ajuste end,
    decidido_em = now(), decidido_por = auth.uid(), motivo_decisao = trim(p_motivo) where id = pedido.id;
  insert into public.logs_auditoria (solicitacao_id, admin_id, registro_original_id, registro_novo_id, acao, motivo)
  values (pedido.id, auth.uid(), pedido.registro_original_id, novo_id,
    case when p_aprovar then 'APROVADO' else 'REJEITADO' end, trim(p_motivo));
  return novo_id;
end $$;
revoke all on function public.decidir_ajuste(uuid, boolean, text) from public;
grant execute on function public.decidir_ajuste(uuid, boolean, text) to authenticated;

create table public.limites_login (
  chave text primary key,
  inicio timestamptz not null default now(),
  tentativas integer not null default 1
);
alter table public.limites_login enable row level security;
revoke all on public.limites_login from public, anon, authenticated;

create function public.consumir_limite_login(p_ip text, p_cpf text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare contador_ip integer; contador_cpf integer;
begin
  if length(p_ip) <> 64 or length(p_cpf) <> 64 then return false; end if;
  insert into public.limites_login(chave) values ('ip:' || p_ip)
  on conflict (chave) do update set
    inicio = case when limites_login.inicio < now() - interval '15 minutes' then now() else limites_login.inicio end,
    tentativas = case when limites_login.inicio < now() - interval '15 minutes' then 1 else limites_login.tentativas + 1 end
  returning tentativas into contador_ip;
  insert into public.limites_login(chave) values ('cpf:' || p_cpf)
  on conflict (chave) do update set
    inicio = case when limites_login.inicio < now() - interval '15 minutes' then now() else limites_login.inicio end,
    tentativas = case when limites_login.inicio < now() - interval '15 minutes' then 1 else limites_login.tentativas + 1 end
  returning tentativas into contador_cpf;
  return contador_ip <= 30 and contador_cpf <= 10;
end $$;
revoke all on function public.consumir_limite_login(text, text) from public, anon, authenticated;
grant execute on function public.consumir_limite_login(text, text) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidencias', 'evidencias', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf']);
create policy evidencias_leitura on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and public.is_active_user()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy evidencias_insercao on storage.objects for insert to authenticated
  with check (bucket_id = 'evidencias' and public.is_active_user()
    and (storage.foldername(name))[1] = auth.uid()::text);

alter publication supabase_realtime add table public.registros_ponto;
alter publication supabase_realtime add table public.solicitacoes_ajuste;
alter publication supabase_realtime add table public.perfis_usuarios;

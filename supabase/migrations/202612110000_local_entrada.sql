create table public.locais_permitidos (
  id uuid primary key default gen_random_uuid(),
  tipo_batida public.tipo_batida not null,
  latitude numeric not null check (latitude between -90 and 90),
  longitude numeric not null check (longitude between -180 and 180),
  raio_metros integer not null check (raio_metros > 0),
  descricao text not null,
  ativo boolean not null default true
);
alter table public.locais_permitidos enable row level security;
revoke all on public.locais_permitidos from anon, authenticated;
grant select on public.locais_permitidos to authenticated;
create policy locais_permitidos_leitura on public.locais_permitidos for select to authenticated
  using (public.is_active_user());

insert into public.locais_permitidos (tipo_batida, latitude, longitude, raio_metros, descricao)
values ('ENTRADA', -26.2332096, -52.6713791, 150, 'Palmasnet - R. Tamóio, 76, Centro, Pato Branco - PR');

create function public.local_permitido(p_tipo public.tipo_batida, p_lat numeric, p_lon numeric)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select not exists (select 1 from public.locais_permitidos where tipo_batida = p_tipo and ativo)
    or exists (
      select 1 from public.locais_permitidos l
      where l.tipo_batida = p_tipo and l.ativo
        and 2 * 6371000 * asin(least(1, sqrt(
          power(sin(radians((l.latitude - p_lat)::double precision / 2)), 2) +
          cos(radians(p_lat::double precision)) * cos(radians(l.latitude::double precision)) *
          power(sin(radians((l.longitude - p_lon)::double precision / 2)), 2)
        ))) <= l.raio_metros
    );
$$;
revoke all on function public.local_permitido(public.tipo_batida, numeric, numeric) from public, anon;
grant execute on function public.local_permitido(public.tipo_batida, numeric, numeric) to authenticated;

drop policy registros_insercao on public.registros_ponto;
create policy registros_insercao on public.registros_ponto for insert to authenticated
  with check (public.is_active_user() and usuario_id = auth.uid()
    and latitude is not null and longitude is not null and precisao_gps_metros is not null
    and foto_selfie_url = auth.uid()::text || '/' || id::text || '.jpg'
    and public.local_permitido(tipo_batida, latitude, longitude));

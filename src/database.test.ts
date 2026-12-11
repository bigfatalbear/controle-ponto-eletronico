import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashRegistro } from './lib'

const admin = '11111111-1111-4111-8111-111111111111'
const alice = '22222222-2222-4222-8222-222222222222'
const bob = '33333333-3333-4333-8333-333333333333'
const original = '44444444-4444-4444-8444-444444444444'
const request = '55555555-5555-4555-8555-555555555555'
const foraLocal = '66666666-6666-4666-8666-666666666666'
const outroTipo = '77777777-7777-4777-8777-777777777777'
let db: PGlite

async function actingAs(id: string) {
  await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);`)
}
const insert = (id: string, user: string, hash: string, tipo = 'ENTRADA', lat = -26.2332096, lon = -52.6713791) => `
  insert into public.registros_ponto(id, usuario_id, tipo_batida, data_hora_dispositivo, fuso_horario,
    latitude, longitude, precisao_gps_metros, foto_selfie_url, user_agent, origem_conexao, hash_integridade)
  values ('${id}', '${user}', '${tipo}', '2026-01-01T10:00:00Z', 'UTC', ${lat}, ${lon}, 10,
    '${user}/${id}.jpg', 'teste', 'ONLINE', ${hash})`

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } })
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema extensions; create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to authenticated;
    grant select, insert on storage.objects to authenticated;
    create publication supabase_realtime;
  `)
  await db.exec(await readFile(new URL('../supabase/migrations/202612030001_initial.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612110000_local_entrada.sql', import.meta.url), 'utf8'))
  await db.exec(`
    insert into auth.users(id) values ('${admin}'), ('${alice}'), ('${bob}');
    insert into public.perfis_usuarios(id, nome_completo, cpf, role) values
      ('${admin}', 'Admin', '00000000001', 'admin'),
      ('${alice}', 'Alice', '00000000002', 'funcionario'),
      ('${bob}', 'Bob', '00000000003', 'funcionario');
    insert into storage.objects(bucket_id, name) values ('evidencias', '${alice}/foto.jpg'), ('evidencias', '${bob}/foto.jpg');
  `)
}, 60000)
afterAll(async () => { await db?.close() })

describe('migração e regras Supabase', () => {
  it('isola perfis e arquivos e permite ao administrador auditá-los', async () => {
    await actingAs(alice)
    expect((await db.query('select id from public.perfis_usuarios')).rows).toHaveLength(1)
    expect((await db.query('select name from storage.objects')).rows).toEqual([{ name: `${alice}/foto.jpg` }])
    await actingAs(admin)
    expect((await db.query('select id from public.perfis_usuarios')).rows).toHaveLength(3)
    expect((await db.query('select name from storage.objects')).rows).toHaveLength(2)
  })
  it('exige autoria, evidências e hash correto na inserção', async () => {
    await actingAs(alice)
    const hash = await hashRegistro({ id: original, usuario_id: alice, tipo_batida: 'ENTRADA', data_hora_dispositivo: '2026-01-01T10:00:00.000Z', fuso_horario: 'UTC' })
    const calculated = await db.query<{ hash: string }>(`select public.hash_ponto('${original}', '${alice}', 'ENTRADA', '2026-01-01T10:00:00Z', 'UTC') as hash`)
    expect(calculated.rows[0].hash).toBe(hash)
    await expect(db.exec(insert(original, alice, `'${'0'.repeat(64)}'`))).rejects.toThrow()
    await expect(db.exec(insert(original, bob, `public.hash_ponto('${original}', '${bob}', 'ENTRADA', '2026-01-01T10:00:00Z', 'UTC')`))).rejects.toThrow()
    await db.exec(insert(original, alice, `public.hash_ponto('${original}', '${alice}', 'ENTRADA', '2026-01-01T10:00:00Z', 'UTC')`))
    await expect(db.exec(`update public.registros_ponto set status = 'ALTERADO' where id = '${original}'`)).rejects.toThrow()
    await expect(db.exec(`delete from public.registros_ponto where id = '${original}'`)).rejects.toThrow()
  })
  it('aceita entrada somente dentro do local permitido e mantém os demais tipos livres', async () => {
    await actingAs(bob)
    const hash = (id: string, tipo: string) => `public.hash_ponto('${id}', '${bob}', '${tipo}', '2026-01-01T10:00:00Z', 'UTC')`
    await expect(db.exec(insert(foraLocal, bob, hash(foraLocal, 'ENTRADA'), 'ENTRADA', 0, 0))).rejects.toThrow()
    await expect(db.exec(insert(foraLocal, bob, hash(foraLocal, 'ENTRADA'), 'ENTRADA', -26.24, -52.68))).rejects.toThrow()
    await db.exec(insert(foraLocal, bob, hash(foraLocal, 'ENTRADA'), 'ENTRADA', -26.2332, -52.6714))
    await db.exec(insert(outroTipo, bob, hash(outroTipo, 'SAIDA'), 'SAIDA', 0, 0))
  })
  it('aprova atomicamente, preserva o original e impede uma segunda decisão', async () => {
    await actingAs(alice)
    await db.exec(`insert into public.solicitacoes_ajuste(id, usuario_id, registro_original_id, tipo_batida, data_hora_solicitada, fuso_horario, justificativa)
      values ('${request}', '${alice}', '${original}', 'ENTRADA', '2026-01-01T09:00:00Z', 'UTC', 'Horário incorreto')`)
    await expect(db.exec(`select public.decidir_ajuste('${request}', true, 'motivo suficiente')`)).rejects.toThrow()
    await actingAs(admin)
    await expect(db.exec(`select public.decidir_ajuste('${request}', true, 'curto')`)).rejects.toThrow()
    expect((await db.query(`select status from public.solicitacoes_ajuste where id = '${request}'`)).rows).toEqual([{ status: 'PENDENTE' }])
    await db.exec(`select public.decidir_ajuste('${request}', true, 'Correção autorizada')`)
    expect((await db.query(`select status from public.registros_ponto where id = '${original}'`)).rows).toEqual([{ status: 'ALTERADO' }])
    expect((await db.query(`select acao from public.logs_auditoria where solicitacao_id = '${request}'`)).rows).toEqual([{ acao: 'APROVADO' }])
    expect((await db.query(`select id from public.registros_ponto where usuario_id = '${alice}'`)).rows).toHaveLength(2)
    await expect(db.exec(`select public.decidir_ajuste('${request}', true, 'Segunda tentativa')`)).rejects.toThrow()
  })
})

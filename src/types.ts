export type Tipo = 'ENTRADA' | 'SAIDA_ALMOCO' | 'VOLTA_ALMOCO' | 'SAIDA'
export const tipos: Tipo[] = ['ENTRADA', 'SAIDA_ALMOCO', 'VOLTA_ALMOCO', 'SAIDA']
export const tipoLabel: Record<Tipo, string> = {
  ENTRADA: 'Entrada', SAIDA_ALMOCO: 'Saída para almoço',
  VOLTA_ALMOCO: 'Volta do almoço', SAIDA: 'Saída'
}
export interface Perfil {
  id: string
  nome_completo: string
  cpf: string
  cargo: string
  departamento: string
  role: 'admin' | 'funcionario'
  jornada_diaria_minutos: number
  ativo: boolean
  criado_em?: string
}
export type SessionProfile = Pick<Perfil, 'id' | 'nome_completo' | 'role' | 'ativo' | 'jornada_diaria_minutos' | 'criado_em'>
export interface Registro {
  id: string
  nsr: number
  usuario_id: string
  tipo_batida: Tipo
  data_hora_servidor: string
  data_hora_dispositivo: string
  fuso_horario: string
  latitude: number | null
  longitude: number | null
  precisao_gps_metros: number | null
  endereco_aproximado: string | null
  foto_selfie_url: string | null
  ip_publico: string | null
  user_agent: string
  origem_conexao: 'ONLINE' | 'OFFLINE_SINCRONIZADO'
  hash_integridade: string
  status: 'VALIDO' | 'ALTERADO' | 'PENDENTE_APROVACAO' | 'REJEITADO'
  observacao: string | null
}
export interface Pendente {
  registro: Omit<Registro, 'nsr' | 'data_hora_servidor' | 'status' | 'observacao'>
  foto: string
}
export interface Ajuste {
  id: string
  usuario_id: string
  registro_original_id: string | null
  tipo_batida: Tipo
  data_hora_solicitada: string
  fuso_horario: string
  justificativa: string
  anexo_path: string | null
  status: 'PENDENTE' | 'APROVADO' | 'REJEITADO'
  criado_em: string
  motivo_decisao: string | null
}

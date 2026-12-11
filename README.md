# Controle de ponto eletrônico

PWA React/Vite para funcionários e administradores, com Supabase Auth, PostgreSQL, Storage privado e Realtime. A captura usa câmera frontal, GPS e fila local em IndexedDB. A interface funciona em português e se adapta a telas pequenas.

## Pré-requisitos e configuração

1. Use Node.js 22.12 ou superior e crie um projeto Supabase. Execute **uma única vez**, no SQL Editor desse projeto, as migrações `supabase/migrations/202612030001_initial.sql` e `supabase/migrations/202612110000_local_entrada.sql`, nesta ordem. A primeira cria tabelas, políticas RLS, RPCs, bucket privado e publicação Realtime; a segunda cadastra o local permitido para batidas de entrada. Não execute sobre tabelas existentes com os mesmos nomes.
2. Na configuração da API do Supabase, mantenha o limite máximo de linhas em **pelo menos 1.000**, necessário para a paginação. Habilite Auth por e-mail/senha.
3. Crie o primeiro usuário no Supabase Auth e copie seu UUID. No SQL Editor, execute o exemplo abaixo substituindo os valores de demonstração por dados do próprio usuário. O CPF deve conter 11 dígitos, sem pontuação; não use os valores de exemplo em produção.

   ```sql
   insert into public.perfis_usuarios (id, nome_completo, cpf, role)
   values ('00000000-0000-0000-0000-000000000000', 'NOME DO ADMINISTRADOR', '00000000000', 'admin');
   ```

4. Instale e autentique a [Supabase CLI](https://supabase.com/docs/guides/cli), vincule-a ao projeto e publique as funções:

   ```sh
   supabase link --project-ref SEU_PROJECT_REF
   supabase functions deploy login-cpf --no-verify-jwt
   supabase functions deploy criar-colaborador
   supabase functions deploy meu-ip
   ```

   A configuração também está em `supabase/config.toml`. As funções usam os segredos internos `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` disponibilizados pelo ambiente Edge do Supabase. **Nunca** coloque a service-role key no frontend, em `.env.example` ou no Git. A função de criação valida o usuário e o papel administrativo no servidor; ela cria apenas funcionários. Para trocar papéis administrativos, utilize um procedimento restrito no SQL Editor.
5. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com a URL e a chave **pública anon** do projeto. Publique o frontend via HTTPS; câmera, geolocalização e Web Crypto exigem contexto seguro. `localhost` também é contexto seguro em navegadores compatíveis.
6. Execute:

   ```sh
   npm install
   npm run dev
   ```

   Para validar e gerar a versão de produção, use `npm test` e `npm run build`; `npm run preview` serve o build localmente. Configure o host para encaminhar rotas desconhecidas a `index.html`. No primeiro acesso online, use **Instale o app** no topo da tela. No iPhone/iPad, use Compartilhar → Adicionar à Tela de Início no Safari; no Android, use Instalar app ou Adicionar à tela inicial no menu do Chrome. O app instalado abre em janela própria, sem precisar de loja de aplicativos.

O administrador pode criar funcionários na interface com e-mail, CPF e senha temporária; transmita a senha por canal seguro. O cadastro confirma o e-mail automaticamente e não envia uma mensagem de redefinição: configure um processo de troca de senha antes do uso real. Cargo, departamento, jornada e situação podem ser editados na interface. Não há seed de usuários ou senhas reais.

Para convites e recuperação de senha, configure no Supabase Auth a URL do site e as URLs de redirecionamento permitidas. O usuário define uma nova senha no link recebido; na tela de entrada, a recuperação exige informar o e-mail. Em GitHub Pages, configure as variáveis públicas `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` no repositório, e ajuste `VITE_BASE_PATH` no workflow se o nome do repositório mudar. O workflow inclui `404.html` para rotas diretas do aplicativo.

Os testes de banco usam PostgreSQL incorporado com um ambiente mínimo que simula Auth e Storage; eles não substituem a validação em um projeto Supabase real. O `package.json` fixa `glob` no Workbox para evitar vulnerabilidades das versões transitivas anteriores; confira a compatibilidade ao atualizar o gerador PWA.

## Fluxos e operação

- **Login:** e-mail/senha usa Supabase Auth diretamente. CPF/senha usa a Edge Function `login-cpf`, que consulta o e-mail com credencial privilegiada no servidor e devolve uma resposta genérica de erro. A função limita tentativas por CPF e IP em janelas de 15 minutos, com chaves HMAC em vez de CPF/IP em texto no banco. Configure também limitação de tráfego no gateway/WAF e monitore abuso; cabeçalhos de IP dependem do proxy confiável. Programe a remoção periódica, por tarefa administrativa, de linhas de `public.limites_login` cujo `inicio` tenha mais de um dia. Revogação ou rotação da service-role key invalida as chaves de limite anteriores.
- **Batidas:** o funcionário escolhe o tipo, autoriza GPS e câmera, e confirma a foto. O JPEG é reduzido a no máximo 640 × 480. O horário do dispositivo, fuso, GPS, precisão e user agent são informados pelo cliente. Quando disponível online, a função `meu-ip` informa o endereço observado pelo proxy; esse IP não é uma prova de identidade. Nenhum serviço de geocodificação externa é consultado: o endereço aproximado pode permanecer vazio. Um comprovante pode ser impresso ou salvo em PDF pela caixa de impressão do navegador.
- **Offline:** é necessário ter acessado o aplicativo online antes e possuir sessão local válida. O shell é armazenado pelo service worker; o perfil mínimo e as batidas com fotos ficam no IndexedDB do navegador. A fila é vinculada ao UUID da conta e é enviada ao abrir o aplicativo ou quando a conexão retorna, enquanto o aplicativo estiver aberto. Não há sincronização em segundo plano com o aplicativo fechado. O comprovante provisório não possui NSR; o NSR é atribuído pelo banco ao sincronizar. Não limpe os dados do navegador nem saia da conta sem antes sincronizar; dados locais podem ser perdidos ou acessados por outra pessoa com acesso ao dispositivo. O bloqueio/desativação de uma conta só pode ser conhecido ao reconectar. Em modo offline, histórico e ajustes não consultam o servidor.
- **Local da entrada:** a batida de entrada só é aceita dentro de 150 m de [Palmasnet, R. Tamóio, 76, Centro, Pato Branco - PR](https://maps.app.goo.gl/DRNFPcncWK1SnaGx9). O app bloqueia a captura fora do raio e mostra a distância; o banco também rejeita a inserção, mesmo que o cliente envie coordenadas falsas. Os demais tipos de batida não têm essa restrição. Para mudar o local ou o raio, atualize `public.locais_permitidos` no SQL Editor e mantenha `LOCAL_ENTRADA_PADRAO` em `src/lib.ts` com os mesmos valores (usado quando o aparelho está offline).
- **Edição e cálculo:** em *Meu ponto*, cada batida válida tem **Editar**: o funcionário corrige tipo/horário com motivo e anexo opcional, e a alteração vai para aprovação do administrador sem apagar o registro original. O painel **Cálculo de horas** mostra as batidas e as horas de cada dia, o total do mês, o previsto pela jornada e o saldo estimado, explicando que só entram pares completos de batidas.
- **Ajustes:** o funcionário solicita inclusão ou correção com justificativa e anexo opcional. O administrador informa motivo para aprovar ou rejeitar. A RPC `decidir_ajuste` bloqueia a solicitação, preserva o registro original marcando-o `ALTERADO`, insere o substituto e um log em uma transação. Aprovações concorrentes não podem alterar o mesmo original duas vezes. Ajustes administrativos não reaproveitam GPS ou selfie como se fossem evidências do novo horário.
- **Auditoria e relatórios:** fotos e anexos ficam no bucket privado `evidencias`, acessíveis ao proprietário ou administrador por URLs assinadas de curta duração. O dashboard acompanha alterações via Realtime; o CSV é baixado e o PDF é gerado pela impressão do navegador. Os dias e meses seguem o fuso do navegador que consulta os dados. O indicador de possível atraso compara ausência de batida ao horário de referência informado na tela, não a uma escala individual. O saldo é uma estimativa com base nos dias com batidas e na jornada cadastrada; não considera feriados, faltas, jornadas noturnas ou regras de folha.

## Segurança e limitações

RLS restringe leitura aos próprios dados ou a administradores ativos; concessões por coluna impedem que o cliente altere NSR, horário do servidor, status ou papel. Registros e logs não podem ser apagados ou sobrescritos pelo aplicativo. Uploads usam caminhos por usuário e bucket privado; um upload bem-sucedido seguido de falha na criação do registro pode deixar um objeto órfão. Defina uma rotina administrativa de retenção que identifique órfãos com segurança antes de removê-los.

O SHA-256 cobre somente UUID da batida, UUID do usuário, tipo, hora do dispositivo em milissegundos e fuso, nesta ordem, separados por `|`. O servidor confere o formato ao inserir; a auditoria recalcula o hash. **Não é assinatura digital nem prova inviolável:** um cliente comprometido pode forjar dados e hash, relógio, GPS, origem, IP ou foto. A hora de recebimento do servidor em batidas offline não comprova quando foram capturadas. As URLs assinadas concedem acesso temporário a quem as possuir; evite compartilhá-las.

Este projeto é uma base técnica, não uma certificação de REP-P ou garantia de conformidade com a Portaria 671/2021, LGPD ou outras normas. Antes da produção, avalie requisitos legais, tratamento de dados biométricos e localização, retenção, consentimento ou outra base legal, acessibilidade, backups, monitoramento, limites de taxa e recuperação de incidentes. Teste o projeto Supabase real, as políticas, funções, Realtime e os dispositivos/navegadores de destino.

# Mapa Participativo — WebMap para consultas públicas

Aplicação WebGIS de coleta de contribuições georreferenciadas sobre os usos pretendidos da água, com projetos independentes, edição administrativa de camadas e link/QR Code público por projeto.

Esta versão é independente do ChatGPT: usa React/Vite, Cloudflare Workers, D1 (dados compartilhados) e R2 (arquivos geográficos). Nenhum projeto, arquivo de cliente, senha ou dado de contribuição acompanha o repositório.

## Publicação pelo painel da Cloudflare (sem instalar programas)

1. Entre em https://dash.cloudflare.com/ e selecione a conta que será proprietária da aplicação.
2. Em **Storage & databases > R2 > Overview**, ative R2 se ainda não estiver habilitado. Confira a franquia e as condições de cobrança antes de ativar. R2 possui franquia gratuita, mas excedentes podem ser cobrados.
3. Em **Workers & Pages**, selecione **Create application** e conecte o GitHub. Autorize o repositório deste projeto.
4. Escolha a branch `main` e o nome da aplicação `webmap-consulta-publica`.
5. Configure:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy && npx wrangler d1 migrations apply DB --remote`
   - Root directory: a raiz do repositório
   - Node.js: 22 ou superior (se necessário, variável de build NODE_VERSION=22)
6. Execute **Save and Deploy**. O Wrangler provisiona D1 e R2 pela configuração do projeto e aplica as migrações do banco. Se faltar permissão para provisionar recursos, crie o banco `webmap-consulta-publica-db` e o bucket `webmap-consulta-publica-camadas` no painel e confira os bindings DB e BUCKET.
7. No Worker publicado, em **Settings > Variables and Secrets**, adicione um Secret chamado `ADMIN_PASSWORD`, usando uma senha forte e exclusiva de pelo menos 16 caracteres. Não coloque a senha no GitHub. Selecione Deploy para aplicar.
8. Abra o endereço público `workers.dev` retornado pelo painel. Use **Entrar como administrador**; crie um projeto e compartilhe o link direto **Participante**. Os participantes não precisam de conta nem senha.

Se a página informar que o banco não foi inicializado, confira os logs do deploy, em especial o comando de migração D1. Caso a publicação por Git solicite autorização ou habilitação dos serviços, conclua as etapas na conta Cloudflare.

Links oficiais:
- Workers Builds: https://developers.cloudflare.com/workers/ci-cd/builds/
- Secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- R2: https://developers.cloudflare.com/r2/get-started/
- Migrações D1: https://developers.cloudflare.com/d1/reference/migrations/

## Desenvolvimento local

Requer Node.js 22 ou superior.

```bash
npm install
npm run check
npm run build
npm run db:local
```

Crie um arquivo local `.dev.vars` contendo `ADMIN_PASSWORD` com uma senha de desenvolvimento de ao menos 16 caracteres. O arquivo é ignorado pelo Git. Execute `npx wrangler dev` para servir o frontend e a API local. O endereço URL estende-se por todo o aplicativo, não apenas um site estático. Para deploy CLI autenticado na sua conta Cloudflare, use `npm run deploy` e configure o segredo via painel ou `npx wrangler secret put ADMIN_PASSWORD`.

## Dados e privacidade

- O banco novo começa vazio; projetos e arquivos salvos no ambiente anterior não são transferidos automaticamente. Conserve a instalação anterior e seus arquivos até concluir eventual migração.
- O administrador pode gerar códigos de apresentação descartáveis com validade de oito horas. Participantes acessam o mapa pelo QR Code, sem autenticação, e podem criar pontos somente durante a coleta aberta.
- Os links diretos de cada projeto são públicos; não compartilhe mapas que contenham informação restrita ou pessoal. O ID do projeto é aleatório, e não há listagem pública de projetos.
- Senhas e sessões de administração são protegidas no servidor. A senha deve ser exclusiva; a revogação dos acessos temporários está na área administrativa.
- Não use GitHub Pages como backend: as contribuições precisam ser consolidadas entre dispositivos no D1.
- Código ainda em etapa de protótipo; testado com banco e bucket locais. Publicação, capacidade para uma audiência com muitos participantes e acesso a partir de rede externa devem ser testados após o deploy.

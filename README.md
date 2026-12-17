# Mapa Participativo — WebMap para consultas públicas

Aplicação WebGIS de coleta de contribuições georreferenciadas sobre os usos pretendidos da água, com projetos independentes, edição administrativa de camadas e link/QR Code público por projeto.

Esta versão é independente do ChatGPT: usa React/Vite, Cloudflare Workers, D1 (dados compartilhados e camadas geográficas). Nenhum projeto, arquivo de cliente, senha ou dado de contribuição acompanha o repositório.

## Publicação pelo painel da Cloudflare (sem instalar programas)

1. Entre em https://dash.cloudflare.com/ e selecione a conta que será proprietária da aplicação.
2. Não é necessário ativar R2: as camadas são divididas em registros menores no D1.
3. Em **Workers & Pages**, selecione **Create application** e conecte o GitHub. Autorize o repositório deste projeto.
4. Escolha a branch `main` e o nome da aplicação `webmap-consulta-p-blica`.
5. Configure:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy && npx wrangler d1 migrations apply DB --remote`
   - Root directory: a raiz do repositório
   - Node.js: 22 ou superior (se necessário, variável de build NODE_VERSION=22)
6. Execute **Save and Deploy**. O Wrangler provisiona D1 pela configuração do projeto e aplica as migrações do banco. Se faltar permissão, crie o banco `webmap-consulta-publica-db` no painel e confira o binding DB.
7. No Worker publicado, em **Settings > Variables and Secrets**, adicione um Secret chamado `ADMIN_PASSWORD`, usando uma senha forte e exclusiva de pelo menos 16 caracteres. Não coloque a senha no GitHub. Selecione Deploy para aplicar.
8. Na aba **Domains** do Worker, verifica que `workers.dev` está habilitado (Enable, se estiver Disabled). Abra o endereço público `workers.dev` retornado pelo painel. Use **Entrar como administrador**; crie um projeto e compartilhe o link direto **Participante**. Os participantes não precisam de conta nem senha.

Se a página informar que o banco não foi inicializado, confira os logs do deploy, em especial o comando de migração D1. Caso a publicação por Git solicite autorização ou habilitação dos serviços, conclua as etapas na conta Cloudflare.

Links oficiais:
- Workers Builds: https://developers.cloudflare.com/workers/ci-cd/builds/
- Secrets: https://developers.cloudflare.com/workers/configuration/secrets/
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
- Código ainda em etapa de protótipo; testado com banco local. Publicação, capacidade para uma audiência com muitos participantes e acesso a partir de rede externa devem ser testados após o deploy.

Na versão provisória, o D1 também armazena as camadas vetoriais em blocos de texto. Limite de 15 MB por camada; o plano gratuito possui limite de 500 MB por banco e cotas diárias. Para produção em maior escala, avalie armazenamento de objetos R2.

Após alterar o Deploy command no painel, uma nova compilação precisa executar todas as migrações. O status Ready do Worker por si só confirma o código publicado, não a inicialização das tabelas.

## Consultas públicas e participação
- A aba **Consultas** permite cadastrar nome, município, data e definir se a consulta aceita participação anônima. Cada consulta possui o próprio QR Code e pode ser encerrada ou reaberta independentemente das demais; o projeto não tem suspensão global. O botão Encerrar/Reabrir consulta está também no topo do editor, para a consulta selecionada. A ação Excluir na aba Consultas exige confirmação e remove definitivamente apenas a consulta selecionada, seus participantes e suas contribuições; seu QR Code deixa de funcionar. Exporte os resultados previamente se precisar preservá-los. O link geral do projeto permanece apenas para visualização.
- Os campos Nome e Organização estão sempre visíveis. A opção **Participação individual** vem marcada e exige os dois campos. Ao desmarcá-la, somente a organização é obrigatória; o nome permanece opcional. Se a consulta permitir, também é possível escolher **Não quero me identificar**. Não há senha, cadastro de conta nem código de recuperação. O navegador recebe uma identidade técnica aleatória em cookie seguro; cada pessoa só modifica seus próprios pontos naquele navegador. A identidade é mantida no navegador, sem opção de reinício na tela pública. Nome e órgão ficam disponíveis somente à administração. Os pontos da consulta ficam sempre visíveis aos participantes.
- Depois de participar, basta selecionar a categoria, marcar o local e salvar o ponto. Outros pontos aparecem em cinza.
- O editor possui **Simular participante**. Cada clique usa um contexto independente, protegido pelo acesso administrativo. Os pontos de simulação são separados dos resultados reais; na aba **Resultados**, marque "Incluir pontos de simulação" para visualizá-los/exportá-los com o campo simulacao=1.
- Na aba **Resultados**, os botões Baixar CSV e Baixar GeoJSON consultam novamente o banco e geram um único arquivo com todos os pontos de todos os participantes e categorias da consulta em exibição (ou de todas as consultas, conforme a seleção), independentemente dos filtros do mapa. CSV e GeoJSON incluem consulta_id, consulta, municipio, data_consulta, participante_id, participante_nome, orgao, atualizado_utc e simulacao. A identificação anônima tem um ID técnico sem nome/órgão. Registros anteriores permanecem com os novos campos vazios.
- As migrações 0006 e 0007 adicionam tabelas e colunas sem excluir registros. Confirme a execução antes de usar em audiência.

### Área de estudo

Na aba **Restrições**, selecione uma camada de polígonos em **Área de estudo**. A união dos polígonos e multipolígonos (inclusive o contorno, exceto o interior dos vazios) delimita onde participantes e simulações podem criar e editar pontos. A regra é aplicada também no servidor e independe da visibilidade da camada. Para remover a restrição, selecione **Sem restrição espacial**. A configuração vale para todas as consultas do projeto; pontos anteriores não são apagados. O administrador pode excluir a camada depois de remover a definição, e continua podendo cadastrar pontos no editor sem essa restrição.

### Camada-alvo

Na aba **Restrições**, escolha **Alvo**, informe a distância máxima em metros e clique em **Salvar alvo**. São elegíveis camadas vetoriais de pontos, linhas e polígonos (incluindo geometrias multipartes). A distância geodésica esférica é medida até a geometria mais próxima, inclusive no interior de segmentos; um ponto dentro de um polígono-alvo tem distância zero. O limite é aplicado pelo navegador e pelo servidor às contribuições dos participantes e simulações, cumulativamente à área de estudo, mesmo quando a camada-alvo está invisível. Para desativar, escolha **Sem camada-alvo** e salve. O limite vale para todas as consultas do WebMap, sem apagar contribuições anteriores.

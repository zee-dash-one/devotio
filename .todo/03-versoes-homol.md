# 03 — Bíblia Livre como leitura padrão na homologação

## Objetivo

Na homologação, a Bíblia Livre (`blivre`, 66 livros) entra como edição de leitura. A pessoa escolhe a versão e lê nela o devocional, a Bíblia e os recados. O devocional registra a versão em que foi escrito, e o recado registra a versão em que foi enviado.

## Onde estamos

O código de `apps/` e `packages/` voltou ao checkout. A Bíblia Livre ainda não está no seletor, no build nem na homologação. A leitura pública continua só com a Almeida 1911.

## Decisões do Hil

- A pessoa escolhe a versão da leitura. Devocional, Bíblia e recados aparecem nessa versão.
- A tela informa a versão em que o devocional foi escrito e a versão em que o recado foi enviado, quando ela for outra.
- Fonte: `damarals/biblias` `data/canonical/BLIVRE`, conferida com o projeto BLIVRE.
- Licença: CC BY 4.0. A tela de versões mostra Diego Santos, Mario Sérgio, Marco Teles, a fonte e a licença.
- Formato interno: o mesmo pacote estático da Almeida 1911 (catálogo, capítulo e busca), fora do JavaScript e fora do precache.
- **Mais fácil de ler:** a BLT da eBible não entra (só Novo Testamento). Não há outra fonte completa e limpa. Esse papel espera o Hil indicar a edição.
- **Mais literal:** o TB do damarals é a edição de 2010 da SBB, não a de 1917. Não entra. O papel fica na Almeida 1911, já no sistema.
- **Católica:** Pe. Matos Soares (73 livros) foi conferida e não entra neste passo.

## Plano deste passo

1. Converter a BLIVRE para o corpus do app, com contagem e SHA-256 fixados.
2. Gerar o pacote no build público, sem a trava `DEVOTIO_CLOSED_TEST`.
3. Deixar `blivre` como edição padrão da leitura quando o pacote existir.
4. Mostrar o crédito CC BY 4.0 na tela de versões.
5. Gravar devocional e recado na versão em que foram feitos. Na leitura, mostrar a versão escolhida pela pessoa.
6. Atualizar `docs/product.md`, `docs/architecture.md` e `docs/operations.md` quando a edição estiver no build.

## Checklist

- [x] Hil: a pessoa escolhe a versão e lê nela devocional, Bíblia e recados. A tela registra a versão original quando for outra.
- [x] BLT da eBible e TB 2010 ficam de fora. Matos Soares fica para outro passo.
- [x] Checkout de `apps/` e `packages/` restaurado.
- [x] Fonte da BLIVRE baixada, contada (66 livros, 1.189 capítulos, 31.102 versículos) e com hash `adb8b30e32aaa33adca48ec537fb205388a892e76ee89eb03830d8ba46dd8deb`.
- [x] Pacote estático de `blivre` no build público.
- [x] Seletor com a Bíblia Livre em primeiro, crédito CC BY 4.0, e ela como padrão quando não há escolha salva.
- [x] Local e homologação oferecem a Bíblia Livre; a leitura segue a versão escolhida.
- [ ] `npm run lint`, `npm run typecheck`, `npm run test` e `npm run build:ready`.
- [ ] Backend de homologação publicado pelo Hil com o melchior, antes do merge, porque o validador de seleção aceita `blivre`.
- [ ] PR aberto e merge na `main` para a web de homologação.

# Chopp na Tela

Uma simulação de um copo de cerveja no navegador, com inclinação por sensores ou por arrasto.

## Desenvolvimento

Requer Node.js 22.13 ou superior e npm. Na raiz do projeto:

```sh
npm ci
npm run dev
```

Abra o endereço apresentado pelo Vite. Para validar as alterações:

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
```

O CI executa o lint, a verificação de tipos, os testes e o build em cada push e pull request.

## Sensores e controlos

Em dispositivos móveis, abra a aplicação por HTTPS e aceite os pedidos de orientação e movimento quando apresentados; a disponibilidade depende do navegador e das respetivas definições. Se não houver eventos de orientação, arraste horizontalmente para inclinar. Também pode usar as setas esquerda e direita, e Enter para mostrar as opções. Solte a tecla ou o ponteiro para voltar à posição vertical. Sacudir para encher depende de eventos de movimento; o botão **Encher** funciona sem eles. Tela cheia, bloqueio de orientação e manter o ecrã ligado são opcionais e podem não ser suportados.

## Distribuição

`npm run build` gera `dist/index.html` com JavaScript e CSS incorporados. Publique **todo** o diretório `dist`: o manifesto e o ícone continuam a ser ficheiros separados. O manifesto permite a instalação em navegadores compatíveis, mas não há service worker nem garantia de funcionamento offline. Para instalação e sensores, sirva os ficheiros por HTTPS. O bloqueio de orientação e o comportamento em ecrã inteiro variam consoante o navegador; teste em dispositivos reais.

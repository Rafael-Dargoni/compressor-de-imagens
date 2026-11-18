# Compressor de imagens online grátis

Comprima imagens **JPG e PNG em lote**, escolha a meta em KB por arquivo e baixe tudo em um único ZIP. O processamento acontece no navegador, sem cadastro e sem enviar suas imagens a um servidor.

**[Abrir o compressor](https://freeimgcompress.vercel.app/)**

## Como usar

1. Clique em **Selecionar imagens** ou arraste seus arquivos para a área de envio.
2. Defina a **meta por imagem**, em KB, e a **resolução mínima**.
3. Clique em **Comprimir imagens** para ver o tamanho final, as dimensões e a diferença visual estimada de cada imagem recomprimida.
4. Clique em **Baixar ZIP** para salvar o lote.

A meta é aplicada a cada arquivo. Se o app não conseguir atingi-la dentro dos limites de resolução e qualidade usados na compressão, ele sinaliza o resultado como **Acima da meta**. A diferença visual é estimada na resolução de saída, e a redução das dimensões aparece separadamente.

## Formatos e limites

| Item | Comportamento |
| --- | --- |
| Entrada | JPG, JPEG e PNG de até 100 MB por imagem |
| Saída | JPEGs recomprimidos continuam em JPEG. PNGs recomprimidos saem em WebP com transparência. |
| Originais | Os arquivos no disco são preservados. Imagens que já cabem na meta entram no ZIP como estão. |
| Lotes | Sem cota de uso. Cada lote deve ter menos de 4 GB no total e está sujeito à memória disponível no navegador. |

## Rodar no computador

No Windows, dê dois cliques em **Abrir.cmd** no Explorador de Arquivos. O projeto usa **Node.js 22.2 ou superior** para o servidor local.

Para iniciar pelo terminal, na raiz do projeto, execute:

```sh
npm ci
npm start
```

Abra `http://127.0.0.1:48722/` e mantenha o terminal aberto enquanto usa o app.

## Publicar na Vercel

Importe este repositório na Vercel e use a raiz do repositório como diretório do projeto. O arquivo [vercel.json](vercel.json) publica a pasta `public/` diretamente, sem etapa de build ou instalação de dependências.

O frontend usa **HTML, CSS e JavaScript**, com Canvas para redimensionar e recomprimir as imagens no navegador.

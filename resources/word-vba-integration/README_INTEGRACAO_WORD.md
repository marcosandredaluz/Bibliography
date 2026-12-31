# Integração com o Microsoft Word (Windows)

A faixa "Bibliografia Forense" conversa com o aplicativo aberto, em `http://127.0.0.1:23119`.

- **`Bibliografia.bas`**: a macro. Está em Windows-1252 com CRLF, como o editor do Word exige; não salve em UTF-8.
- **`customUI14.xml`**: os botões da faixa.

## Instalar

No aplicativo, abra **Manuscrito** e use o botão de instalar a extensão. O Word só permite montar o modelo se a opção "Confiar no acesso ao modelo de objeto do projeto do VBA" estiver marcada na Central de Confiabilidade.

À mão: no Word, `Alt+F11`, importe `Bibliografia.bas`, salve como `Bibliografia.dotm` e escolha esse arquivo no aplicativo.

## Citações

- **Campo do Word** (padrão): atualiza numeração e estilo.
- **Texto com marcador**: para documentos que vão ao LibreOffice ou Google Docs; não é atualizado.

Os arquivos `.py`, `build_engine.bat` e `setup_word_integration.iss` são de um motor antigo que o aplicativo não usa.

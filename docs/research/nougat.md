# Nougat (`facebookresearch/nougat`)

- **Repositório:** https://github.com/facebookresearch/nougat
- **Licença real verificada:** código sob MIT, porém os pesos dos modelos estão sob **CC-BY-NC** (`README.md`), restritos a uso não comercial.
- **O que faz melhor que o Bibliography hoje:** OCR neural ponta a ponta de PDFs científicos digitalizados ou com equações matemáticas complexas diretamente para texto estruturado.
- **O que pode ser aproveitado:** apenas integração opcional como serviço externo executado pelo próprio usuário para PDFs digitalizados sem camada de texto, sem redistribuir pesos no instalador.
- **Forma de integração recomendada:** serviço externo opcional apenas (ou descartar do núcleo padrão por causa do peso do modelo e da restrição CC-BY-NC dos pesos).
- **Esforço estimado e risco:** P (como conector externo opcional); risco alto se os pesos CC-BY-NC fossem empacotados em distribuição Apache-2.0.

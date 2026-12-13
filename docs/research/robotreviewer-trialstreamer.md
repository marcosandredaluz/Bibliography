# RobotReviewer (`ijmarshall/robotreviewer`) e Trialstreamer (`ijmarshall/trialstreamer`)

- **Repositórios:** https://github.com/ijmarshall/robotreviewer e https://github.com/ijmarshall/trialstreamer
- **Licenças reais verificadas:** `robotreviewer` sob **GPL-3.0** (`LICENSE` e API GitHub); `trialstreamer` sem arquivo `LICENSE` na raiz, remetendo no `README.md` ao RobotReviewer (**GPL-3.0**).
- **O que faz melhor que o Bibliography hoje:** extração automática de elementos PICO (População, Intervenção, Comparador, Desfecho) e sentenças de suporte para domínios de risco de viés em ensaios clínicos randomizados.
- **O que pode ser aproveitado:** apenas o estudo conceitual da apresentação de sentenças-âncora por domínio de viés e extração PICO como sugestão preliminar (`pending_human_review`), sem copiar código GPL. O Bibliography já implementa sugestões heurísticas ancoradas por SHA-256 em `electron/rob_assessor.cjs` e extração PICO em `electron/insights.cjs`.
- **Forma de integração recomendada:** clean-room apenas (aprimorar heurísticas próprias em `electron/rob_assessor.cjs` e `electron/insights.cjs` mantendo revisão humana obrigatória).
- **Esforço estimado e risco:** M; risco nulo de licença em implementação clean-room.

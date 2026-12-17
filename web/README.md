# ProjetoAI LPO — prova de conceito PWA para iPhone

Página de medição isolada do aplicativo Android. Ela não altera a raiz do
repositório, o APK nem o workflow Android: tudo desta prova vive em `web/`
e a publicação usa apenas `.github/workflows/pages-web.yml`.

Objetivo: medir, num iPhone real, se o Safari sustenta a análise de pose
rápida o bastante para uma futura versão web/PWA da análise de LPO.

## O que a página mede

- Câmera traseira via `getUserMedia`, pedindo 1280×720 e 60 fps como
  ideal e mostrando resolução/fps reais entregues pelo aparelho;
- MediaPipe Pose Landmarker web oficial (`@mediapipe/tasks-vision`
  fixado), delegate GPU com fallback CPU visível na tela;
- Modelos lite e full selecionáveis, até 4 poses detectadas com trava
  numa pessoa (maior pose + continuidade do centro do corpo);
- Esqueleto desenhado em canvas, com os punhos em destaque;
- FPS instantâneo e sustentado da inferência, FPS da câmera, tempos de
  inferência médio/p50/p95, percentual de quadros com punhos visíveis e
  visibilidade média dos punhos;
- Meta de medição de 3 minutos, botão de reiniciar e botão de copiar o
  resultado em texto para enviar ao treinador/desenvolvedor;
- PWA com manifest, ícones e service worker. Modelo e WASM são
  baixados de fontes oficiais fixadas na primeira abertura e guardados
  em cache em runtime; nenhum binário de modelo entra no git.

Nenhum vídeo é gravado ou enviado. A inferência roda no aparelho.

## Critérios de aprovação

Amostra mínima para veredito: 30 segundos e 300 quadros analisados.
Meta completa: 3 minutos contínuos, de preferência num iPhone
intermediário (linha 12/13/14), não só no topo de linha.

Aprovado se, ao mesmo tempo:

- FPS efetivo sustentado **≥ 24** (ideal ≥ 30);
- Tempo de inferência p95 **≤ 50 ms**;
- Punhos visíveis em **≥ 90%** dos quadros.

Abaixo de ~20 fps sustentados, a velocidade de pico da barra tende a
sair subestimada; nesse caso o PWA não deve prometer esse número.

## Como testar no iPhone

1. Abra a URL publicada no **Safari**;
2. Para testar como app: Compartilhar → **Adicionar à Tela de Início** e
   abra pelo ícone;
3. Toque em **Iniciar câmera e medição** e permita a câmera;
4. Fique de corpo inteiro no quadro, de lado se possível, e deixe
   medindo por 3 minutos mexendo-se como num levantamento;
5. Toque em **Copiar resultado** e envie o texto copiado;
6. Repita com o outro modelo (lite/full) se quiser comparar;
7. Para testar offline: depois de uma medição completa com internet,
   feche, ative o modo avião e abra de novo pelo ícone.

Limites conhecidos: o iOS pode pedir permissão de câmera a cada
abertura do web app e pode expurgar o cache de origens pouco usadas;
se isso acontecer, a página avisa o estado do cache e baixa de novo na
próxima abertura com internet.

## Desenvolvimento

```bash
cd web
npm ci
npm test
npm run typecheck
npm run build
npm run dev
```

A publicação é automática no GitHub Pages quando há push em `main`
tocando `web/**` ou o workflow de Pages.

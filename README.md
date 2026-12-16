# ProjetoAI-LPO

Módulo de análise de levantamento de peso olímpico (LPO) do ProjetoAI, desenvolvido de forma isolada antes da integração ao aplicativo.

Movimentos previstos:

- **Snatch** (arranco)
- **Clean** (primeira parte do arremesso)
- **Jerk** (segundo tempo)
- **Clean & Jerk** (movimento completo)

> Estado atual: protótipo standalone testável (versão 0.1.0), com app
> Expo/React Native próprio e APK de teste gerado pelo GitHub Actions.
> Nada foi integrado ao ProjetoAI principal. O funcionamento no aparelho
> ainda precisa ser confirmado em teste real.

## Objetivo

Analisar cada levantamento por fases e entregar um feedback no padrão do ProjetoAI:

1. **Veredito** do levantamento;
2. **O que foi bem**;
3. **O que faltou**;
4. **Próxima tentativa**, com uma orientação prática e sem alterar carga ou prescrição automaticamente.

## O que será medido

### Barra

- Trajetória da barra durante o levantamento;
- Maior afastamento horizontal em relação à posição inicial;
- Altura máxima alcançada;
- Velocidade média da puxada e velocidade de pico;
- Tempo até a extensão e tempo de entrada até a recepção;
- Posição da barra na recepção em relação à linha do meio do pé.

Centímetros e metros por segundo dependem de calibração de escala (por exemplo, o diâmetro conhecido da anilha), câmera lateral fixa e captura rápida — idealmente 60 fps. Sem calibração, a trajetória é apenas relativa.

### Posicionamento corporal por fase

- **Saída:** altura do quadril, inclinação do tronco e ombros em relação à barra;
- **Puxada:** quadril e ombros subindo juntos, posição dos joelhos e proximidade da barra;
- **Transição:** joelhos recuando e ombros sobre a barra;
- **Extensão:** alinhamento de ombro, quadril, joelho e tornozelo, incluindo elevação do calcanhar;
- **Recepção do Snatch:** profundidade (quadril abaixo do topo do joelho), tronco, cotovelos travados e barra sobre o meio do pé;
- **Recepção do Clean:** cotovelos altos, tronco firme e estabilidade na subida;
- **Jerk:** profundidade e verticalidade do dip, velocidade do drive, comprimento do split, canela da frente, joelho de trás e posição final da barra.

## Ângulo de câmera

Uma câmera só tem limites, então o ângulo recomendado muda por objetivo:

| Objetivo | Ângulo recomendado |
| --- | --- |
| Trajetória e velocidade da barra, tronco e fases da puxada | Lateral, a 3–4 m, corpo inteiro e barra no quadro |
| Split, abertura dos pés e simetria | Diagonal de 45° ou frontal |

## Limites honestos

- A análise é feita no aparelho; nenhum vídeo é gravado ou enviado.
- A pessoa analisada é travada para não misturar esqueletos quando há outras pessoas no ambiente.
- Não mede força nos pés, pressão no chão, torque nas articulações nem curvatura exata da coluna.
- Velocidade de pico exige taxa de análise maior que a da análise corporal genérica atual; isso precisa ser validado no aparelho real.
- Os critérios de feedback serão calibrados com o treinador a partir de vídeos reais, considerando diferenças de antropometria — não existe uma posição única ideal para todos.

## Protótipo atual (0.1.0)

App standalone em português, sem login e sem backend:

1. **Início:** escolha Snatch, Clean, Jerk ou Clean & Jerk, informe carga
   (kg) e sua altura (cm, usada para calibrar a escala) e confira a
   orientação de câmera do movimento;
2. **Câmera:** pose MediaPipe no aparelho, com pessoa travada (o
   esqueleto não pula para outra pessoa), botão trocar pessoa e
   iniciar/finalizar tentativa;
3. **Resultado:** veredito, o que foi bem, o que faltou, próxima
   tentativa, gráfico da trajetória, velocidade média e de pico, altura
   máxima, afastamento, tempos de fase e posição corporal por fase.

Limites do MVP, mostrados também na tela de resultado:

- A posição da barra é **estimada pelo ponto médio dos punhos**. O
  rastreamento real da anilha/barra é a próxima etapa;
- A escala usa a altura informada (distância nariz–tornozelo ≈ 90% da
  altura). Câmera fora do eixo lateral, corpo cortado ou poucos quadros
  degradam a leitura; com leitura fraca, o app avisa em vez de inventar
  número;
- A velocidade de pico depende da taxa de análise que o aparelho
  sustentar; o resultado mostra quantos quadros/s foram alcançados.

### Instalar e testar o APK

1. Baixe o APK de teste (`projetoai-lpo-teste.apk`) do artefato do
   workflow **Android APK (teste)** no GitHub Actions;
2. Instale no Android (pode ser preciso permitir instalação de fontes
   desconhecidas). É um APK de teste assinado com chave de debug, não é
   build de loja;
3. Abra **ProjetoAI LPO**, escolha o movimento, informe carga e altura,
   permita a câmera, posicione o celular conforme a orientação, toque em
   **Iniciar tentativa**, faça o levantamento e toque em **Finalizar e
   analisar**.

### Desenvolvimento

```bash
npm ci
npm run modelos   # baixa os modelos .task oficiais (fora do git)
npm test          # testes da lógica de análise (sequências sintéticas)
npx tsc --noEmit  # typecheck
npx expo lint     # lint
```

O APK sai pelo workflow `.github/workflows/android-apk.yml`
(`workflow_dispatch`): baixa os modelos, roda testes/typecheck/lint,
faz o prebuild Android e compila `assembleRelease` arm64.

## Roteiro

1. Preview navegável das telas — feito;
2. Protótipo standalone com barra estimada pelos punhos e escala pela
   altura do atleta — feito (0.1.0), aguardando validação no aparelho;
3. Rastreamento real da barra/anilha com calibração de escala;
4. Feedback calibrado com vídeos reais do treinador;
5. Integração ao ProjetoAI somente após aprovação do protótipo.

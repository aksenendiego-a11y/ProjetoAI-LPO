# ProjetoAI-LPO

Módulo de análise de levantamento de peso olímpico (LPO) do ProjetoAI, desenvolvido de forma isolada antes da integração ao aplicativo.

Movimentos previstos:

- **Snatch** (arranco)
- **Clean** (primeira parte do arremesso)
- **Jerk** (segundo tempo)
- **Clean & Jerk** (movimento completo)

> Estado atual: especificação e preview aprovados para estudo. Ainda não há código de análise neste repositório e nada foi integrado ao ProjetoAI.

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

## Roteiro

1. Preview navegável das telas (início, análise ao vivo, resultado do Snatch e resultado do Clean & Jerk) — feito;
2. Protótipo isolado de rastreamento da barra/anilha com calibração de escala;
3. Detecção de fases do Snatch e do Clean & Jerk;
4. Métricas de velocidade, trajetória e posição corporal por fase;
5. Feedback por levantamento calibrado com vídeos reais;
6. Integração ao ProjetoAI somente após aprovação do protótipo.

// Lógica pura do protótipo de análise de LPO (Snatch, Clean, Jerk e
// Clean & Jerk) a partir dos pontos corporais detectados no aparelho.
//
// Limites honestos do MVP:
// - A posição da barra é ESTIMADA pelo ponto médio dos punhos. O
//   rastreamento real da anilha/barra é uma etapa futura.
// - Centímetros e m/s usam escala calibrada pela altura informada do
//   atleta (distância nariz–tornozelo ≈ 90% da altura). Câmera fora
//   do eixo lateral, corpo cortado ou poucos quadros degradam a
//   leitura; nesse caso o resultado avisa em vez de inventar número.
// - Nenhum vídeo é gravado ou enviado: só os pontos e os tempos.

export type MovimentoLpo = 'snatch' | 'clean' | 'jerk' | 'cleanJerk';
export type TomLpo = 'positivo' | 'atencao' | 'neutro';

export interface PontoLpo {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

export type NomePontoLpo =
  | 'nose'
  | 'leftShoulder' | 'rightShoulder'
  | 'leftElbow' | 'rightElbow'
  | 'leftWrist' | 'rightWrist'
  | 'leftHip' | 'rightHip'
  | 'leftKnee' | 'rightKnee'
  | 'leftAnkle' | 'rightAnkle'
  | 'leftHeel' | 'rightHeel'
  | 'leftFootIndex' | 'rightFootIndex';

export type PontosLpo = Partial<Record<NomePontoLpo, PontoLpo | null>>;

export interface QuadroLpo {
  /** Timestamp do quadro em milissegundos. */
  t: number;
  pontos: PontosLpo;
  /** Largura/altura da imagem da câmera, para corrigir o eixo x. */
  aspecto?: number;
}

export interface ConfigTentativaLpo {
  movimento: MovimentoLpo;
  cargaKg: number;
  alturaCm: number;
}

export interface FaseLpo {
  nome: string;
  rotulo: string;
  /** Segundos desde o início do movimento detectado. */
  tempoSegundos: number | null;
  detalhe: string;
}

export interface ItemPosicaoLpo {
  rotulo: string;
  valor: string;
  tom: TomLpo;
}

export interface PosicaoFaseLpo {
  fase: string;
  itens: ItemPosicaoLpo[];
}

export interface FeedbackLpo {
  veredito: string;
  tom: TomLpo;
  bem: string;
  faltou: string | null;
  sugestao: string;
}

export interface MetricasJerkLpo {
  velocidadeDrive: number | null;
  dipCm: number | null;
  troncoDipGraus: number | null;
  splitCm: number | null;
  canelaFrenteGraus: number | null;
  barraFrenteCm: number | null;
}

export interface AnaliseLpo {
  movimento: MovimentoLpo;
  cargaKg: number;
  qualidade: 'boa' | 'fraca';
  avisos: string[];
  quadros: number;
  fps: number | null;
  duracaoSegundos: number | null;
  /** Trajetória estimada da barra: x relativo à saída, y = altura. */
  trajetoria: { xCm: number; yCm: number }[];
  velocidadePico: number | null;
  velocidadeMedia: number | null;
  alturaMaximaM: number | null;
  afastamentoMaxCm: number | null;
  recepcaoFrenteCm: number | null;
  tempoAteExtensao: number | null;
  tempoEntrada: number | null;
  fases: FaseLpo[];
  posicao: PosicaoFaseLpo[];
  jerk: MetricasJerkLpo | null;
  feedback: FeedbackLpo;
}

export const ROTULOS_MOVIMENTO: Record<MovimentoLpo, string> = {
  snatch: 'Snatch',
  clean: 'Clean',
  jerk: 'Jerk',
  cleanJerk: 'Clean & Jerk',
};

export const ORIENTACAO_CAMERA: Record<MovimentoLpo, string> = {
  snatch: 'Celular de lado, a 3–4 m, corpo inteiro e barra no quadro.',
  clean: 'Celular de lado, a 3–4 m, corpo inteiro e barra no quadro.',
  jerk: 'Celular em diagonal de 45° para enxergar o split e os pés.',
  cleanJerk: 'De lado para a trajetória; o split do Jerk lê melhor em diagonal de 45°.',
};

// --- Geometria básica ---

function limitar(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function visibilidade(p: PontoLpo | null | undefined): number {
  if (!p) return 0;
  return limitar(Math.min(p.visibility ?? 1, p.presence ?? 1), 0, 1);
}

function medio(a?: PontoLpo | null, b?: PontoLpo | null): PontoLpo | null {
  if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return a ?? b ?? null;
}

export function anguloEntre(a: PontoLpo, vertice: PontoLpo, b: PontoLpo): number {
  const v1 = { x: a.x - vertice.x, y: a.y - vertice.y };
  const v2 = { x: b.x - vertice.x, y: b.y - vertice.y };
  const n1 = Math.hypot(v1.x, v1.y);
  const n2 = Math.hypot(v2.x, v2.y);
  if (!n1 || !n2) return 0;
  const cos = limitar((v1.x * v2.x + v1.y * v2.y) / (n1 * n2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/** 0° = tronco vertical. */
function inclinacaoTronco(ombro: PontoLpo, quadril: PontoLpo): number {
  const dx = ombro.x - quadril.x;
  const dy = ombro.y - quadril.y;
  const norma = Math.hypot(dx, dy);
  if (!norma) return 0;
  return (Math.acos(limitar(-dy / norma, -1, 1)) * 180) / Math.PI;
}

function formatar(v: number | null, casas = 0): string {
  if (v === null || Number.isNaN(v)) return '—';
  return v.toFixed(casas).replace('.', ',');
}

// --- Trava em uma única pessoa ---
// A câmera detecta várias pessoas, mas a análise segue só a travada
// (a maior no quadro no início), para o esqueleto não pular de pessoa
// em academia cheia.

export interface AncoraPessoaLpo {
  x: number;
  y: number;
  tamanho: number;
  ultimoMs: number;
}

export interface SelecaoPessoaLpo<T> {
  pessoa: T | null;
  ancora: AncoraPessoaLpo | null;
  liberou: boolean;
}

function ancoraDe(pontos: PontosLpo, t: number): AncoraPessoaLpo | null {
  const quadris = [pontos.leftHip, pontos.rightHip].filter(Boolean) as PontoLpo[];
  const ombros = [pontos.leftShoulder, pontos.rightShoulder].filter(Boolean) as PontoLpo[];
  if (!quadris.length || !ombros.length) return null;
  const centro = [...quadris, ...ombros];
  const ys = Object.values(pontos).filter(Boolean).map((p) => (p as PontoLpo).y);
  const tamanho = Math.max(...ys) - Math.min(...ys);
  if (tamanho < 0.15) return null;
  return {
    x: centro.reduce((s, p) => s + p.x, 0) / centro.length,
    y: centro.reduce((s, p) => s + p.y, 0) / centro.length,
    tamanho,
    ultimoMs: t,
  };
}

const ESPERA_REENCONTRAR_MS = 2500;

export function selecionarPessoaLpo<T extends PontosLpo>(
  candidatos: T[],
  ancoraAnterior: AncoraPessoaLpo | null,
  t: number,
): SelecaoPessoaLpo<T> {
  const comAncora = candidatos
    .map((pessoa) => ({ pessoa, ancora: ancoraDe(pessoa, t) }))
    .filter((i): i is { pessoa: T; ancora: AncoraPessoaLpo } => i.ancora !== null);
  if (!comAncora.length) {
    const liberou = ancoraAnterior !== null && t - ancoraAnterior.ultimoMs > ESPERA_REENCONTRAR_MS;
    return { pessoa: null, ancora: liberou ? null : ancoraAnterior, liberou };
  }
  const maior = [...comAncora].sort((a, b) => b.ancora.tamanho - a.ancora.tamanho)[0];
  if (!ancoraAnterior) return { pessoa: maior.pessoa, ancora: maior.ancora, liberou: false };
  const melhor = comAncora
    .map((i) => ({
      ...i,
      custo: Math.hypot(i.ancora.x - ancoraAnterior.x, i.ancora.y - ancoraAnterior.y)
        + Math.abs(Math.log(i.ancora.tamanho / ancoraAnterior.tamanho)) * 0.25,
    }))
    .sort((a, b) => a.custo - b.custo)[0];
  if (melhor.custo > 0.38) {
    if (t - ancoraAnterior.ultimoMs <= ESPERA_REENCONTRAR_MS) {
      return { pessoa: null, ancora: ancoraAnterior, liberou: false };
    }
    return { pessoa: maior.pessoa, ancora: maior.ancora, liberou: true };
  }
  return {
    pessoa: melhor.pessoa,
    ancora: {
      x: ancoraAnterior.x * 0.45 + melhor.ancora.x * 0.55,
      y: ancoraAnterior.y * 0.45 + melhor.ancora.y * 0.55,
      tamanho: ancoraAnterior.tamanho * 0.6 + melhor.ancora.tamanho * 0.4,
      ultimoMs: t,
    },
    liberou: false,
  };
}

// --- Série derivada por quadro ---

interface QuadroDerivado {
  t: number;
  barra: PontoLpo;
  quadril: PontoLpo;
  ombro: PontoLpo;
  joelho: PontoLpo;
  tornozelo: PontoLpo;
  pe: PontoLpo | null;
  nariz: PontoLpo | null;
  confianca: number;
  anguloQuadril: number;
  anguloJoelho: number;
  anguloCotovelo: number;
  tronco: number;
  aspecto: number;
  pontos: PontosLpo;
}

function anguloMedioLados(
  pontos: PontosLpo,
  a: NomePontoLpo, b: NomePontoLpo,
  verticeEsq: NomePontoLpo, verticeDir: NomePontoLpo,
  c: NomePontoLpo, d: NomePontoLpo,
): number {
  const valores: number[] = [];
  const esq = [pontos[a], pontos[verticeEsq], pontos[c]];
  const dir = [pontos[b], pontos[verticeDir], pontos[d]];
  if (esq.every(Boolean)) valores.push(anguloEntre(esq[0]!, esq[1]!, esq[2]!));
  if (dir.every(Boolean)) valores.push(anguloEntre(dir[0]!, dir[1]!, dir[2]!));
  if (!valores.length) return 0;
  return valores.reduce((s, v) => s + v, 0) / valores.length;
}

function derivar(quadro: QuadroLpo): QuadroDerivado | null {
  const p = quadro.pontos;
  const barra = medio(p.leftWrist, p.rightWrist);
  const quadril = medio(p.leftHip, p.rightHip);
  const ombro = medio(p.leftShoulder, p.rightShoulder);
  const joelho = medio(p.leftKnee, p.rightKnee);
  const tornozelo = medio(p.leftAnkle, p.rightAnkle);
  if (!barra || !quadril || !ombro || !joelho || !tornozelo) return null;
  const chaves: (PontoLpo | null | undefined)[] = [
    p.leftWrist, p.rightWrist, p.leftHip, p.rightHip,
    p.leftShoulder, p.rightShoulder, p.leftKnee, p.rightKnee,
    p.leftAnkle, p.rightAnkle, p.nose,
  ];
  const confianca = chaves.reduce((s, ponto) => s + visibilidade(ponto), 0) / chaves.length;
  return {
    t: quadro.t,
    barra,
    quadril,
    ombro,
    joelho,
    tornozelo,
    pe: medio(p.leftFootIndex, p.rightFootIndex),
    nariz: p.nose ?? null,
    confianca,
    anguloQuadril: anguloMedioLados(p, 'leftShoulder', 'rightShoulder', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee'),
    anguloJoelho: anguloMedioLados(p, 'leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'),
    anguloCotovelo: anguloMedioLados(p, 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist'),
    tronco: inclinacaoTronco(ombro, quadril),
    aspecto: quadro.aspecto && quadro.aspecto > 0 ? quadro.aspecto : 0.75,
    pontos: p,
  };
}

/** Estimativa instantânea da barra para a tela ao vivo. */
export function estimarBarra(pontos: PontosLpo): { x: number; y: number; confianca: number } | null {
  const barra = medio(pontos.leftWrist, pontos.rightWrist);
  if (!barra) return null;
  return {
    x: barra.x,
    y: barra.y,
    confianca: (visibilidade(pontos.leftWrist) + visibilidade(pontos.rightWrist)) / 2,
  };
}

function suavizar(valores: number[], janela = 3): number[] {
  return valores.map((_, i) => {
    const ini = Math.max(0, i - Math.floor(janela / 2));
    const fim = Math.min(valores.length, ini + janela);
    const trecho = valores.slice(ini, fim);
    return trecho.reduce((s, v) => s + v, 0) / trecho.length;
  });
}

function indiceMaximo(valores: number[], ini: number, fim: number): number {
  let melhor = ini;
  for (let i = ini; i <= Math.min(fim, valores.length - 1); i += 1) {
    if (valores[i] > valores[melhor]) melhor = i;
  }
  return melhor;
}

// --- Análise da tentativa ---

export function analisarTentativaLpo(
  quadrosBrutos: QuadroLpo[],
  config: ConfigTentativaLpo,
): AnaliseLpo {
  const avisos: string[] = [
    'Posição da barra estimada pelo ponto médio dos punhos (rastreamento da anilha é etapa futura).',
  ];
  const derivados = quadrosBrutos
    .map(derivar)
    .filter((q): q is QuadroDerivado => q !== null)
    .sort((a, b) => a.t - b.t);

  const base: AnaliseLpo = {
    movimento: config.movimento,
    cargaKg: config.cargaKg,
    qualidade: 'fraca',
    avisos,
    quadros: derivados.length,
    fps: null,
    duracaoSegundos: null,
    trajetoria: [],
    velocidadePico: null,
    velocidadeMedia: null,
    alturaMaximaM: null,
    afastamentoMaxCm: null,
    recepcaoFrenteCm: null,
    tempoAteExtensao: null,
    tempoEntrada: null,
    fases: [],
    posicao: [],
    jerk: null,
    feedback: {
      veredito: 'Leitura insuficiente',
      tom: 'atencao',
      bem: 'A câmera acompanhou a tentativa, mas não juntei quadros bons o bastante para medir com segurança.',
      faltou: 'Corpo inteiro no quadro, boa luz e celular parado no ângulo recomendado.',
      sugestao: 'Repita a tentativa com o celular de lado, a 3–4 m, sem cortar cabeça, pés ou barra.',
    },
  };

  if (derivados.length < 10) {
    avisos.push(`Só ${derivados.length} quadro(s) utilizável(is): preciso de pelo menos 10.`);
    return base;
  }

  const duracao = (derivados[derivados.length - 1].t - derivados[0].t) / 1000;
  const fps = duracao > 0 ? (derivados.length - 1) / duracao : null;
  base.duracaoSegundos = duracao;
  base.fps = fps;
  if (fps !== null && fps < 20) {
    avisos.push(
      `Taxa de análise de ${formatar(fps)} quadros/s: a velocidade de pico pode ficar subestimada.`,
    );
  }
  const confiancaMedia = derivados.reduce((s, q) => s + q.confianca, 0) / derivados.length;
  if (confiancaMedia < 0.45) {
    avisos.push('Confiança baixa nos pontos do corpo: confira luz, distância e oclusão pela anilha.');
    return base;
  }

  // Escala: maior distância nariz–tornozelo ≈ 90% da altura informada.
  const extensao = Math.max(
    ...derivados.map((q) => (q.nariz ? q.tornozelo.y - q.nariz.y : 0)),
  );
  if (extensao < 0.3 || config.alturaCm < 100 || config.alturaCm > 230) {
    avisos.push('Não consegui calibrar a escala: confira a altura informada e o corpo inteiro no quadro.');
    return base;
  }
  const escalaM = ((config.alturaCm / 100) * 0.9) / extensao;
  const aspecto = derivados[Math.floor(derivados.length / 2)].aspecto;
  const chaoY = Math.max(...derivados.map((q) => Math.max(q.tornozelo.y, q.pe?.y ?? 0)));

  const alturaBruta = derivados.map((q) => (chaoY - q.barra.y) * escalaM);
  const xBruto = derivados.map((q) => q.barra.x * aspecto * escalaM);
  const altura = suavizar(alturaBruta);
  const xBarra = suavizar(xBruto);
  const tempos = derivados.map((q) => q.t / 1000);

  // Velocidade (módulo) por diferença central sobre a trajetória suavizada.
  const velocidades = derivados.map((_, i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(derivados.length - 1, i + 1);
    const dt = tempos[b] - tempos[a];
    if (dt <= 0 || dt > 0.6) return 0;
    const v = Math.hypot(xBarra[b] - xBarra[a], altura[b] - altura[a]) / dt;
    return v > 5 ? 0 : v;
  });

  const ehJerkPuro = config.movimento === 'jerk';
  const alturaInicial = altura.slice(0, 3).reduce((s, v) => s + v, 0) / Math.min(3, altura.length);
  let inicio = altura.findIndex((h) => h > alturaInicial + 0.04);
  if (inicio < 0) inicio = 0;
  const alturaMaxima = Math.max(...altura);
  const indiceAlturaMaxima = altura.indexOf(alturaMaxima);
  if (alturaMaxima - alturaInicial < 0.25 && !ehJerkPuro) {
    avisos.push('A barra quase não subiu nos quadros: confira se a tentativa começou depois de tocar em iniciar.');
    return { ...base, trajetoria: montarTrajetoria(xBarra, altura, inicio) };
  }

  const t0 = tempos[inicio];
  const rel = (i: number) => Math.max(0, tempos[i] - t0);

  // Direção para onde o atleta olha (ponta do pé em relação ao tornozelo).
  const sinais = derivados
    .filter((q) => q.pe)
    .map((q) => Math.sign((q.pe as PontoLpo).x - q.tornozelo.x))
    .filter((s) => s !== 0);
  const sinalFrente = sinais.length
    ? Math.sign(sinais.reduce((s, v) => s + v, 0)) || 1
    : 1;

  let fases: FaseLpo[] = [];
  let posicao: PosicaoFaseLpo[] = [];
  let velocidadePico: number | null = null;
  let velocidadeMedia: number | null = null;
  let afastamentoMaxCm: number | null = null;
  let recepcaoFrenteCm: number | null = null;
  let tempoAteExtensao: number | null = null;
  let tempoEntrada: number | null = null;
  let jerk: MetricasJerkLpo | null = null;
  let recepcaoProfunda: boolean | null = null;
  let cotovelosTravados: boolean | null = null;
  let extensaoCompleta: boolean | null = null;

  const analisarJerk = (ini: number): MetricasJerkLpo => {
    const quadrilY = derivados.map((q) => q.quadril.y);
    const fimBusca = derivados.length - 1;
    const dip = indiceMaximo(quadrilY, ini, Math.min(fimBusca, ini + Math.round((fps ?? 15) * 1.5)));
    const drive = indiceMaximo(velocidades, dip, fimBusca);
    const distanciaPes = derivados.map((q) => {
      const esq = q.pontos.leftAnkle;
      const dir = q.pontos.rightAnkle;
      if (!esq || !dir) return 0;
      return Math.abs(esq.x - dir.x) * aspecto * escalaM * 100;
    });
    const split = indiceMaximo(distanciaPes, drive, fimBusca);
    const qDip = derivados[dip];
    const qSplit = derivados[split];
    const frente = (() => {
      const esq = qSplit.pontos.leftAnkle;
      const dir = qSplit.pontos.rightAnkle;
      const joelhoEsq = qSplit.pontos.leftKnee;
      const joelhoDir = qSplit.pontos.rightKnee;
      if (!esq || !dir || !joelhoEsq || !joelhoDir) return null;
      const frenteEhEsquerdo = (esq.x - dir.x) * sinalFrente > 0;
      const tornozelo = frenteEhEsquerdo ? esq : dir;
      const joelho = frenteEhEsquerdo ? joelhoEsq : joelhoDir;
      const dx = (joelho.x - tornozelo.x) * aspecto;
      const dy = tornozelo.y - joelho.y;
      if (dy <= 0) return null;
      return 90 - (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI;
    })();
    const meioPe = medio(qSplit.pontos.leftFootIndex, qSplit.pontos.rightFootIndex)
      ?? qSplit.tornozelo;
    return {
      velocidadeDrive: velocidades[drive] || null,
      dipCm: Math.max(0, (qDip.quadril.y - derivados[ini].quadril.y) * escalaM * 100),
      troncoDipGraus: qDip.tronco,
      splitCm: distanciaPes[split] || null,
      canelaFrenteGraus: frente,
      barraFrenteCm: (xBarra[split] - meioPe.x * aspecto * escalaM) * sinalFrente * 100,
    };
  };

  if (ehJerkPuro) {
    jerk = analisarJerk(inicio);
    velocidadePico = jerk.velocidadeDrive;
    fases = [
      { nome: 'dip', rotulo: 'Dip', tempoSegundos: null, detalhe: `Dip de ${formatar(jerk.dipCm)} cm, tronco a ${formatar(jerk.troncoDipGraus)}°.` },
      { nome: 'drive', rotulo: 'Drive', tempoSegundos: null, detalhe: `Velocidade do drive de ${formatar(jerk.velocidadeDrive, 2)} m/s.` },
      { nome: 'split', rotulo: 'Split e travamento', tempoSegundos: null, detalhe: `Split de ${formatar(jerk.splitCm)} cm, canela da frente a ${formatar(jerk.canelaFrenteGraus)}°.` },
    ];
    posicao = [{
      fase: 'Jerk',
      itens: [
        { rotulo: 'Dip', valor: `${formatar(jerk.dipCm)} cm`, tom: (jerk.dipCm ?? 99) <= 20 ? 'positivo' : 'atencao' },
        { rotulo: 'Tronco no dip', valor: `${formatar(jerk.troncoDipGraus)}°`, tom: (jerk.troncoDipGraus ?? 99) <= 12 ? 'positivo' : 'atencao' },
        { rotulo: 'Split', valor: `${formatar(jerk.splitCm)} cm`, tom: (jerk.splitCm ?? 0) >= 60 ? 'positivo' : 'atencao' },
        { rotulo: 'Barra na recepção', valor: `${formatar(jerk.barraFrenteCm)} cm`, tom: Math.abs(jerk.barraFrenteCm ?? 99) <= 8 ? 'positivo' : 'atencao' },
      ],
    }];
  } else {
    // Puxada (Snatch/Clean/Clean & Jerk): fases pela altura da barra,
    // ângulos de quadril/joelho e posição do quadril na recepção.
    const alturaJoelho = derivados.map((q) => (chaoY - q.joelho.y) * escalaM);
    let transicao = altura.findIndex((h, i) => i > inicio && h >= alturaJoelho[i]);
    if (transicao < 0) transicao = Math.min(inicio + 1, derivados.length - 1);
    const extensaoScore = derivados.map((q) => q.anguloQuadril + q.anguloJoelho);
    const limiteRecepcao = Math.min(
      derivados.length - 1,
      indiceAlturaMaxima + Math.round((fps ?? 15) * 1.2),
    );
    // A extensão acontece antes de a barra chegar perto do topo; sem
    // esse limite, ficar em pé no fim do levantamento seria confundido
    // com a extensão da puxada.
    const limiarTopo = alturaInicial + (alturaMaxima - alturaInicial) * 0.65;
    let limiteExtensao = altura.findIndex((h, i) => i > transicao && h >= limiarTopo);
    if (limiteExtensao < 0) limiteExtensao = indiceAlturaMaxima;
    const extensao = indiceMaximo(
      extensaoScore,
      transicao,
      Math.max(transicao, limiteExtensao),
    );
    const quadrilY = derivados.map((q) => q.quadril.y);
    const recepcao = indiceMaximo(quadrilY, extensao, limiteRecepcao);

    velocidadePico = Math.max(...velocidades.slice(inicio, Math.max(inicio + 1, recepcao))) || null;
    const trechoPuxada = velocidades.slice(inicio, Math.max(inicio + 1, extensao));
    velocidadeMedia = trechoPuxada.length
      ? trechoPuxada.reduce((s, v) => s + v, 0) / trechoPuxada.length
      : null;
    const xReferencia = xBarra.slice(0, 3).reduce((s, v) => s + v, 0)
      / Math.min(3, xBarra.length);
    afastamentoMaxCm = Math.max(
      ...xBarra.slice(inicio, Math.max(inicio + 1, recepcao)).map((x) => Math.abs(x - xReferencia) * 100),
    );
    const qRecepcao = derivados[recepcao];
    const meioPe = medio(qRecepcao.pontos.leftFootIndex, qRecepcao.pontos.rightFootIndex)
      ?? qRecepcao.tornozelo;
    recepcaoFrenteCm = (xBarra[recepcao] - meioPe.x * aspecto * escalaM) * sinalFrente * 100;
    tempoAteExtensao = rel(extensao);
    tempoEntrada = Math.max(0, tempos[recepcao] - tempos[extensao]);
    recepcaoProfunda = qRecepcao.quadril.y >= qRecepcao.joelho.y;
    cotovelosTravados = config.movimento === 'clean' || config.movimento === 'cleanJerk'
      ? null
      : qRecepcao.anguloCotovelo >= 150;
    extensaoCompleta = derivados[extensao].anguloQuadril >= 155
      && derivados[extensao].anguloJoelho >= 150;

    fases = [
      { nome: 'saida', rotulo: 'Saída', tempoSegundos: 0, detalhe: `Tronco a ${formatar(derivados[inicio].tronco)}°, barra a ${formatar(altura[inicio] * 100)} cm do chão.` },
      { nome: 'transicao', rotulo: 'Transição', tempoSegundos: rel(transicao), detalhe: 'Barra passou da altura do joelho.' },
      { nome: 'extensao', rotulo: 'Extensão', tempoSegundos: rel(extensao), detalhe: extensaoCompleta ? 'Quadril e joelho estendidos.' : 'Extensão incompleta de quadril/joelho.' },
      { nome: 'recepcao', rotulo: 'Recepção', tempoSegundos: rel(recepcao), detalhe: recepcaoProfunda ? 'Quadril abaixo do topo do joelho.' : 'Recepção alta: quadril acima do topo do joelho.' },
    ];
    posicao = [
      {
        fase: 'Saída',
        itens: [
          { rotulo: 'Tronco', valor: `${formatar(derivados[inicio].tronco)}°`, tom: derivados[inicio].tronco <= 50 ? 'positivo' : 'atencao' },
          { rotulo: 'Quadril', valor: `${formatar(derivados[inicio].anguloQuadril)}°`, tom: 'neutro' },
        ],
      },
      {
        fase: 'Extensão',
        itens: [
          { rotulo: 'Quadril', valor: `${formatar(derivados[extensao].anguloQuadril)}°`, tom: derivados[extensao].anguloQuadril >= 155 ? 'positivo' : 'atencao' },
          { rotulo: 'Joelho', valor: `${formatar(derivados[extensao].anguloJoelho)}°`, tom: derivados[extensao].anguloJoelho >= 150 ? 'positivo' : 'atencao' },
        ],
      },
      {
        fase: 'Recepção',
        itens: [
          { rotulo: 'Profundidade', valor: recepcaoProfunda ? 'profunda' : 'alta', tom: recepcaoProfunda ? 'positivo' : 'atencao' },
          { rotulo: 'Tronco', valor: `${formatar(qRecepcao.tronco)}°`, tom: qRecepcao.tronco <= 30 ? 'positivo' : 'atencao' },
          ...(cotovelosTravados === null
            ? [{ rotulo: 'Cotovelos', valor: `${formatar(qRecepcao.anguloCotovelo)}°`, tom: 'neutro' as TomLpo }]
            : [{ rotulo: 'Cotovelos', valor: cotovelosTravados ? 'travados' : 'moles', tom: cotovelosTravados ? 'positivo' as TomLpo : 'atencao' as TomLpo }]),
          { rotulo: 'Barra x meio do pé', valor: `${formatar(recepcaoFrenteCm)} cm`, tom: Math.abs(recepcaoFrenteCm) <= 8 ? 'positivo' : 'atencao' },
        ],
      },
    ];

    if (config.movimento === 'cleanJerk') {
      // Jerk começa quando, depois da recepção, o atleta volta a ficar
      // em pé com a barra nos ombros (quadril e joelho estendidos).
      let inicioJerk = -1;
      for (let i = recepcao; i < derivados.length; i += 1) {
        if (derivados[i].anguloQuadril >= 150 && derivados[i].anguloJoelho >= 150) {
          inicioJerk = i;
          break;
        }
      }
      if (inicioJerk >= 0 && derivados.length - inicioJerk >= 8) {
        jerk = analisarJerk(inicioJerk);
        fases.push(
          { nome: 'dip', rotulo: 'Dip do Jerk', tempoSegundos: rel(inicioJerk), detalhe: `Dip de ${formatar(jerk.dipCm)} cm, tronco a ${formatar(jerk.troncoDipGraus)}°.` },
          { nome: 'split', rotulo: 'Split e travamento', tempoSegundos: null, detalhe: `Split de ${formatar(jerk.splitCm)} cm, drive a ${formatar(jerk.velocidadeDrive, 2)} m/s.` },
        );
        posicao.push({
          fase: 'Jerk',
          itens: [
            { rotulo: 'Dip', valor: `${formatar(jerk.dipCm)} cm`, tom: (jerk.dipCm ?? 99) <= 20 ? 'positivo' : 'atencao' },
            { rotulo: 'Split', valor: `${formatar(jerk.splitCm)} cm`, tom: (jerk.splitCm ?? 0) >= 60 ? 'positivo' : 'atencao' },
            { rotulo: 'Canela da frente', valor: `${formatar(jerk.canelaFrenteGraus)}°`, tom: (jerk.canelaFrenteGraus ?? 0) >= 75 ? 'positivo' : 'atencao' },
          ],
        });
      } else {
        avisos.push('Não identifiquei o Jerk depois do Clean nesta tentativa; analisei só o Clean.');
      }
    }
  }

  const feedback = gerarFeedback(config, {
    afastamentoMaxCm,
    recepcaoFrenteCm,
    recepcaoProfunda,
    cotovelosTravados,
    extensaoCompleta,
    jerk,
  });

  return {
    ...base,
    qualidade: 'boa',
    trajetoria: montarTrajetoria(xBarra, altura, inicio),
    velocidadePico,
    velocidadeMedia,
    alturaMaximaM: alturaMaxima,
    afastamentoMaxCm,
    recepcaoFrenteCm,
    tempoAteExtensao,
    tempoEntrada,
    fases,
    posicao,
    jerk,
    feedback,
  };
}

function montarTrajetoria(
  xBarra: number[],
  altura: number[],
  inicio: number,
): { xCm: number; yCm: number }[] {
  return xBarra.map((x, i) => ({
    xCm: (x - xBarra[inicio]) * 100,
    yCm: altura[i] * 100,
  }));
}

interface SinaisFeedback {
  afastamentoMaxCm: number | null;
  recepcaoFrenteCm: number | null;
  recepcaoProfunda: boolean | null;
  cotovelosTravados: boolean | null;
  extensaoCompleta: boolean | null;
  jerk: MetricasJerkLpo | null;
}

function gerarFeedback(config: ConfigTentativaLpo, sinais: SinaisFeedback): FeedbackLpo {
  const bem: string[] = [];
  const faltou: string[] = [];
  let sugestao = 'Mantenha a carga e repita buscando o mesmo padrão.';

  if (config.movimento === 'jerk' || (config.movimento === 'cleanJerk' && sinais.jerk)) {
    const jerk = sinais.jerk;
    if (jerk) {
      if ((jerk.dipCm ?? 99) <= 20) bem.push('dip curto e controlado');
      else {
        faltou.push(`o dip desceu ${formatar(jerk.dipCm)} cm, fundo demais para o drive`);
        sugestao = 'Dip curto e vertical, depois empurre o chão e avance o pé da frente com mais decisão.';
      }
      if ((jerk.splitCm ?? 0) >= 60) bem.push('split com bom comprimento');
      else if (jerk.splitCm !== null) {
        faltou.push(`o split ficou curto (${formatar(jerk.splitCm)} cm)`);
        if (sugestao.startsWith('Mantenha')) {
          sugestao = 'Avance o pé da frente com mais decisão e baixe o quadril no split.';
        }
      }
      if (Math.abs(jerk.barraFrenteCm ?? 0) > 8) {
        faltou.push('a barra terminou deslocada em relação ao meio do pé, com risco de perder para frente');
      }
    }
  }
  if (config.movimento !== 'jerk') {
    if (sinais.extensaoCompleta) bem.push('extensão de quadril e joelho completa');
    else if (sinais.extensaoCompleta === false) {
      faltou.push('a extensão ficou incompleta antes da entrada');
      sugestao = 'Termine de estender quadril e joelho antes de entrar embaixo da barra.';
    }
    if ((sinais.afastamentoMaxCm ?? 0) > 10) {
      faltou.push(`a barra afastou ${formatar(sinais.afastamentoMaxCm)} cm do corpo na puxada`);
      sugestao = 'Pense em “cotovelos para cima e barra raspando a camisa” depois do joelho.';
    } else if (sinais.afastamentoMaxCm !== null) {
      bem.push('barra perto do corpo na puxada');
    }
    if (sinais.recepcaoProfunda) bem.push('recepção profunda');
    else if (sinais.recepcaoProfunda === false && config.movimento === 'snatch') {
      faltou.push('a recepção foi alta, com o quadril acima do joelho');
      if (sugestao.startsWith('Mantenha')) {
        sugestao = 'Entre mais rápido embaixo da barra e receba com o quadril abaixo do joelho.';
      }
    }
    if (sinais.cotovelosTravados) bem.push('cotovelos travados na recepção');
    else if (sinais.cotovelosTravados === false) {
      faltou.push('os cotovelos não travaram na recepção');
    }
    if (Math.abs(sinais.recepcaoFrenteCm ?? 0) > 8) {
      faltou.push('a barra foi recebida deslocada do meio do pé');
    }
  }

  const nome = ROTULOS_MOVIMENTO[config.movimento];
  if (!faltou.length) {
    return {
      veredito: `${nome} bem executado`,
      tom: 'positivo',
      bem: bem.length ? `Você teve ${bem.join(', ')}.` : 'O padrão do levantamento ficou consistente.',
      faltou: null,
      sugestao,
    };
  }
  return {
    veredito: bem.length ? `${nome} bom, com ajuste` : `${nome} abaixo do esperado`,
    tom: 'atencao',
    bem: bem.length ? `Você teve ${bem.join(', ')}.` : 'A tentativa foi registrada e medida.',
    faltou: `${faltou.join('; ').replace(/^./, (l) => l.toUpperCase())}.`,
    sugestao: `${sugestao} Não mude a carga por causa disso.`,
  };
}

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  analisarTentativaLpo,
  selecionarPessoaLpo,
  type PontosLpo,
  type QuadroLpo,
} from '../src/lib/lpo';

interface PoseChave {
  t: number;
  barra: [number, number];
  quadril: [number, number];
  ombro: [number, number];
  joelho: [number, number];
  tornozeloEsq?: number;
  tornozeloDir?: number;
  cotoveloDobrado?: boolean;
}

const TORNOZELO_Y = 0.92;

function pontosDe(pose: PoseChave, visibilidade = 0.95): PontosLpo {
  const [barraX, barraY] = pose.barra;
  const [quadrilX, quadrilY] = pose.quadril;
  const [ombroX, ombroY] = pose.ombro;
  const [joelhoX, joelhoY] = pose.joelho;
  const tornozeloEsq = pose.tornozeloEsq ?? 0.45;
  const tornozeloDir = pose.tornozeloDir ?? 0.47;
  const dobra = pose.cotoveloDobrado ? 0.06 : 0;
  const cotovelo: [number, number] = [
    (ombroX + barraX) / 2 + dobra,
    (ombroY + barraY) / 2,
  ];
  const p = (x: number, y: number) => ({ x, y, visibility: visibilidade, presence: visibilidade });
  return {
    nose: p(ombroX + 0.02, Math.max(0.05, ombroY - 0.14)),
    leftShoulder: p(ombroX - 0.01, ombroY),
    rightShoulder: p(ombroX + 0.01, ombroY),
    leftElbow: p(cotovelo[0] - 0.01, cotovelo[1]),
    rightElbow: p(cotovelo[0] + 0.01, cotovelo[1]),
    leftWrist: p(barraX - 0.01, barraY),
    rightWrist: p(barraX + 0.01, barraY),
    leftHip: p(quadrilX - 0.01, quadrilY),
    rightHip: p(quadrilX + 0.01, quadrilY),
    leftKnee: p(joelhoX - 0.01, joelhoY),
    rightKnee: p(joelhoX + 0.01, joelhoY),
    leftAnkle: p(tornozeloEsq, TORNOZELO_Y),
    rightAnkle: p(tornozeloDir, TORNOZELO_Y),
    leftFootIndex: p(tornozeloEsq + 0.04, 0.94),
    rightFootIndex: p(tornozeloDir + 0.04, 0.94),
  };
}

function interpolar(chaves: PoseChave[], fps = 30): QuadroLpo[] {
  const quadros: QuadroLpo[] = [];
  const fim = chaves[chaves.length - 1].t;
  for (let t = 0; t <= fim + 0.001; t += 1 / fps) {
    let i = 0;
    while (i < chaves.length - 2 && chaves[i + 1].t < t) i += 1;
    const a = chaves[i];
    const b = chaves[i + 1];
    const f = b.t === a.t ? 0 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    const mistura = (u: [number, number], v: [number, number]): [number, number] => [
      u[0] + (v[0] - u[0]) * f,
      u[1] + (v[1] - u[1]) * f,
    ];
    quadros.push({
      t: Math.round(t * 1000),
      aspecto: 0.75,
      pontos: pontosDe({
        t,
        barra: mistura(a.barra, b.barra),
        quadril: mistura(a.quadril, b.quadril),
        ombro: mistura(a.ombro, b.ombro),
        joelho: mistura(a.joelho, b.joelho),
        tornozeloEsq: (a.tornozeloEsq ?? 0.45)
          + ((b.tornozeloEsq ?? 0.45) - (a.tornozeloEsq ?? 0.45)) * f,
        tornozeloDir: (a.tornozeloDir ?? 0.47)
          + ((b.tornozeloDir ?? 0.47) - (a.tornozeloDir ?? 0.47)) * f,
        cotoveloDobrado: f < 0.5 ? a.cotoveloDobrado : b.cotoveloDobrado,
      }),
    });
  }
  return quadros;
}

const SNATCH_BOM: PoseChave[] = [
  { t: 0, barra: [0.50, 0.78], quadril: [0.42, 0.55], ombro: [0.52, 0.38], joelho: [0.50, 0.72] },
  { t: 0.5, barra: [0.49, 0.70], quadril: [0.44, 0.48], ombro: [0.50, 0.30], joelho: [0.47, 0.70] },
  { t: 0.8, barra: [0.50, 0.42], quadril: [0.47, 0.42], ombro: [0.47, 0.22], joelho: [0.47, 0.66] },
  { t: 1.1, barra: [0.50, 0.08], quadril: [0.44, 0.74], ombro: [0.47, 0.34], joelho: [0.52, 0.70] },
  { t: 1.6, barra: [0.50, 0.06], quadril: [0.46, 0.48], ombro: [0.46, 0.26], joelho: [0.46, 0.70] },
];

test('snatch bom: mede velocidade, altura, fases e recepção profunda', () => {
  const analise = analisarTentativaLpo(interpolar(SNATCH_BOM), {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.ok((analise.velocidadePico ?? 0) > 1, `pico ${analise.velocidadePico}`);
  assert.ok((analise.alturaMaximaM ?? 0) > 1.4);
  assert.ok((analise.afastamentoMaxCm ?? 99) < 10);
  assert.ok(analise.fases.some((f) => f.nome === 'recepcao'));
  assert.ok(analise.posicao.some((p) => p.itens.some((i) => i.valor === 'profunda')));
  assert.equal(analise.feedback.tom, 'positivo');
});

test('barra afastando do corpo gera ajuste no feedback', () => {
  const chaves = SNATCH_BOM.map((c, i) => (i === 1 || i === 2
    ? { ...c, barra: [0.59, c.barra[1]] as [number, number] }
    : c));
  const analise = analisarTentativaLpo(interpolar(chaves), {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.ok((analise.afastamentoMaxCm ?? 0) > 10, `afastamento ${analise.afastamentoMaxCm}`);
  assert.match(analise.feedback.faltou ?? '', /afastou/);
});

test('recepção alta no snatch é apontada', () => {
  const chaves = SNATCH_BOM.map((c, i) => (i === 3
    ? { ...c, barra: [0.50, 0.20] as [number, number], quadril: [0.44, 0.60] as [number, number] }
    : c));
  const analise = analisarTentativaLpo(interpolar(chaves), {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.ok(analise.posicao.some((p) => p.itens.some((i) => i.valor === 'alta')));
  assert.match(analise.feedback.faltou ?? '', /recepção foi alta/);
});

test('jerk com split curto é apontado', () => {
  const chaves: PoseChave[] = [
    { t: 0, barra: [0.50, 0.30], quadril: [0.46, 0.48], ombro: [0.46, 0.26], joelho: [0.46, 0.70], tornozeloEsq: 0.44, tornozeloDir: 0.48 },
    { t: 0.4, barra: [0.50, 0.36], quadril: [0.46, 0.56], ombro: [0.46, 0.32], joelho: [0.48, 0.70], tornozeloEsq: 0.44, tornozeloDir: 0.48 },
    { t: 0.7, barra: [0.50, 0.16], quadril: [0.46, 0.44], ombro: [0.46, 0.24], joelho: [0.46, 0.68], tornozeloEsq: 0.44, tornozeloDir: 0.48 },
    { t: 1.0, barra: [0.50, 0.07], quadril: [0.46, 0.58], ombro: [0.46, 0.30], joelho: [0.50, 0.72], tornozeloEsq: 0.44, tornozeloDir: 0.52 },
    { t: 1.4, barra: [0.50, 0.06], quadril: [0.46, 0.48], ombro: [0.46, 0.26], joelho: [0.46, 0.70], tornozeloEsq: 0.45, tornozeloDir: 0.47 },
  ];
  const analise = analisarTentativaLpo(interpolar(chaves), {
    movimento: 'jerk', cargaKg: 100, alturaCm: 175,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.ok(analise.jerk);
  const jerk = analise.jerk as NonNullable<typeof analise.jerk>;
  assert.ok((jerk.splitCm ?? 99) < 60, `split ${jerk.splitCm}`);
  assert.ok((jerk.dipCm ?? 0) > 5);
  assert.match(analise.feedback.faltou ?? '', /split ficou curto/);
});

test('leitura fraca avisa em vez de inventar número', () => {
  const poucos = interpolar(SNATCH_BOM).slice(0, 4);
  const analisePoucos = analisarTentativaLpo(poucos, {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175,
  });
  assert.equal(analisePoucos.qualidade, 'fraca');
  assert.equal(analisePoucos.velocidadePico, null);

  const semVisibilidade = interpolar(SNATCH_BOM).map((q) => ({
    ...q,
    pontos: Object.fromEntries(
      Object.entries(q.pontos).map(([nome, ponto]) => [
        nome,
        ponto ? { ...ponto, visibility: 0.1, presence: 0.1 } : ponto,
      ]),
    ) as PontosLpo,
  }));
  const analiseFraca = analisarTentativaLpo(semVisibilidade, {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175,
  });
  assert.equal(analiseFraca.qualidade, 'fraca');
  assert.match(analiseFraca.avisos.join(' '), /Confiança baixa/);
});

test('trava segue a mesma pessoa e ignora quem passa atrás', () => {
  const atleta = pontosDe(SNATCH_BOM[0]);
  const outra = pontosDe({
    ...SNATCH_BOM[0],
    barra: [0.85, 0.5], quadril: [0.85, 0.55], ombro: [0.85, 0.38], joelho: [0.85, 0.72],
    tornozeloEsq: 0.83, tornozeloDir: 0.87,
  });
  const primeira = selecionarPessoaLpo([outra, atleta], null, 0);
  assert.ok(primeira.pessoa);
  const segunda = selecionarPessoaLpo([outra, atleta], primeira.ancora, 100);
  assert.equal(segunda.pessoa, primeira.pessoa);
});

// --- Anilha como ponto da barra ---

/** Anexa a anilha detectada no centro verdadeiro da barra de cada quadro. */
function comAnilha(quadros: QuadroLpo[], raio = 0.1, confianca = 0.8): QuadroLpo[] {
  return quadros.map((q) => {
    const pulso = q.pontos.leftWrist;
    return {
      ...q,
      anilha: pulso
        ? { x: pulso.x + 0.01, y: pulso.y, raio, confianca }
        : null,
    };
  });
}

test('anilha manda na barra mesmo com os punhos escondidos e deslocados', () => {
  const quadros = comAnilha(interpolar(SNATCH_BOM)).map((q) => ({
    ...q,
    pontos: {
      ...q.pontos,
      // Pulso atrás da anilha: leitura deslocada e sem visibilidade.
      leftWrist: { x: 0.85, y: 0.5, visibility: 0, presence: 0 },
      rightWrist: { x: 0.87, y: 0.5, visibility: 0, presence: 0 },
    },
  }));
  const analise = analisarTentativaLpo(quadros, {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175, diametroAnilhaCm: 45,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.equal(analise.fonteBarra, 'anilha');
  assert.equal(analise.percentualAnilha, 100);
  assert.ok((analise.velocidadePico ?? 0) > 1, `pico ${analise.velocidadePico}`);
  assert.ok((analise.alturaMaximaM ?? 0) > 1.4);
  assert.ok((analise.afastamentoMaxCm ?? 99) < 10);
  assert.match(analise.avisos.join(' '), /centro da anilha/);
});

test('escala sai do diâmetro da anilha quando ela é lida', () => {
  // Raio 0,10 da altura do quadro + anilha de 45 cm => escala de
  // 2,25 m por unidade; barra de y=0,78 até y=0,06, chão em 0,94:
  // altura máxima ≈ (0,94 − 0,06) × 2,25 ≈ 1,98 m.
  const analise = analisarTentativaLpo(comAnilha(interpolar(SNATCH_BOM), 0.1), {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175, diametroAnilhaCm: 45,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.ok(
    Math.abs((analise.alturaMaximaM ?? 0) - 1.98) < 0.08,
    `altura ${analise.alturaMaximaM}`,
  );
  assert.match(analise.avisos.join(' '), /Escala calibrada pelo diâmetro da anilha \(45 cm\)/);
});

test('lacuna de ~300 ms sem corpo no meio da puxada ainda analisa', () => {
  const quadros = comAnilha(interpolar(SNATCH_BOM)).map((q) => (
    q.t >= 600 && q.t <= 900 ? { ...q, pontos: {} } : q
  ));
  const analise = analisarTentativaLpo(quadros, {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175, diametroAnilhaCm: 45,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.ok((analise.velocidadePico ?? 0) > 1, `pico ${analise.velocidadePico}`);
  assert.ok(analise.fases.some((f) => f.nome === 'recepcao'));
});

test('sem anilha, volta para a estimativa pelos punhos', () => {
  const analise = analisarTentativaLpo(interpolar(SNATCH_BOM), {
    movimento: 'snatch', cargaKg: 80, alturaCm: 175,
  });
  assert.equal(analise.qualidade, 'boa');
  assert.equal(analise.fonteBarra, 'punhos');
  assert.equal(analise.percentualAnilha, 0);
  assert.match(analise.avisos.join(' '), /estimada pelo ponto médio dos punhos/);
  assert.match(analise.avisos.join(' '), /Escala calibrada pela altura informada/);
});

// Baixa os modelos oficiais float16 (versão 1) do MediaPipe Pose
// Landmarker para assets/models. Os arquivos .task ficam fora do git
// (binários grandes); o CI roda este script antes do prebuild.
import { createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'assets', 'models');

const MODELOS = [
  {
    arquivo: 'pose_landmarker_full.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    tamanhoMinimo: 8_000_000,
  },
  {
    arquivo: 'pose_landmarker_lite.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    tamanhoMinimo: 4_000_000,
  },
];

await mkdir(destino, { recursive: true });

for (const modelo of MODELOS) {
  const caminho = join(destino, modelo.arquivo);
  const existente = await stat(caminho).catch(() => null);
  if (existente && existente.size >= modelo.tamanhoMinimo) {
    console.log(`${modelo.arquivo}: já existe (${existente.size} bytes), pulando.`);
    continue;
  }
  console.log(`Baixando ${modelo.arquivo} de ${modelo.url}`);
  const resposta = await fetch(modelo.url);
  if (!resposta.ok || !resposta.body) {
    throw new Error(`Falha ao baixar ${modelo.arquivo}: HTTP ${resposta.status}`);
  }
  await pipeline(resposta.body, createWriteStream(caminho));
  const baixado = await stat(caminho);
  if (baixado.size < modelo.tamanhoMinimo) {
    throw new Error(`${modelo.arquivo} baixado com tamanho suspeito: ${baixado.size} bytes`);
  }
  console.log(`${modelo.arquivo}: ${baixado.size} bytes.`);
}

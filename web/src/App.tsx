import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { useEffect, useRef, useState } from 'react';

import { average, evaluateVerdict, formatDuration, formatNumber, percentile } from './metrics.mjs';

type ModelName = 'lite' | 'full';
type DelegateName = 'GPU' | 'CPU';
type Phase = 'idle' | 'starting' | 'running' | 'error';

const TASKS_VISION_VERSION = '1.4.0';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const MODEL_URLS: Record<ModelName, string> = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};
const GOAL_SECONDS = 180;
const WARMUP_MS = 2000;

const CONNECTIONS: Array<[number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [24, 26],
  [25, 27], [26, 28], [27, 29], [28, 30], [29, 31], [30, 32],
  [0, 11], [0, 12],
];

interface Stats {
  startedAt: number;
  frames: number;
  inferenceMs: number[];
  frameTimes: number[];
  cameraFrameTimes: number[];
  wristVisibleFrames: number;
  wristVisibilitySum: number;
  posesSeen: number;
}

interface Snapshot {
  durationSeconds: number;
  frames: number;
  instantFps: number | null;
  sustainedFps: number | null;
  cameraFps: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  averageMs: number | null;
  wristVisiblePercent: number | null;
  wristVisibilityAverage: number | null;
  posesSeen: number;
}

const EMPTY_SNAPSHOT: Snapshot = {
  durationSeconds: 0,
  frames: 0,
  instantFps: null,
  sustainedFps: null,
  cameraFps: null,
  p50Ms: null,
  p95Ms: null,
  averageMs: null,
  wristVisiblePercent: null,
  wristVisibilityAverage: null,
  posesSeen: 0,
};

function newStats(now: number): Stats {
  return {
    startedAt: now,
    frames: 0,
    inferenceMs: [],
    frameTimes: [],
    cameraFrameTimes: [],
    wristVisibleFrames: 0,
    wristVisibilitySum: 0,
    posesSeen: 0,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

function centroidAndArea(landmarks: NormalizedLandmark[]) {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  let sumX = 0;
  let sumY = 0;
  for (const point of landmarks) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
    sumX += point.x;
    sumY += point.y;
  }
  return {
    centroid: { x: sumX / landmarks.length, y: sumY / landmarks.length },
    area: Math.max(0, maxX - minX) * Math.max(0, maxY - minY),
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return 'Permissão de câmera negada. Toque em iniciar de novo e permita a câmera; no iPhone, confira também Ajustes → Safari → Câmera.';
    }
    if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') {
      return 'Não encontrei uma câmera utilizável neste aparelho/navegador.';
    }
    if (error.name === 'NotReadableError') {
      return 'A câmera está ocupada por outro aplicativo ou não pôde ser aberta.';
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Algo falhou ao iniciar. Confira a conexão e tente de novo.';
}

export default function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const statsRef = useRef<Stats>(newStats(performance.now()));
  const lockedRef = useRef<{ x: number; y: number } | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const lastTimestampRef = useRef(0);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState('Pronto para medir neste aparelho.');
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<ModelName>('full');
  const [delegate, setDelegate] = useState<DelegateName | null>(null);
  const [delegateNote, setDelegateNote] = useState<string | null>(null);
  const [trackInfo, setTrackInfo] = useState<string>('—');
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY_SNAPSHOT);
  const [cacheInfo, setCacheInfo] = useState('Cache ainda não conferido.');
  const [copyInfo, setCopyInfo] = useState<string | null>(null);
  const [standalone] = useState(
    () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
  );

  const verdict = evaluateVerdict({
    durationSeconds: snapshot.durationSeconds,
    frames: snapshot.frames,
    sustainedFps: snapshot.sustainedFps,
    p95Ms: snapshot.p95Ms,
    wristVisiblePercent: snapshot.wristVisiblePercent,
  });

  function takeSnapshot(now = performance.now()): Snapshot {
    const stats = statsRef.current;
    const durationSeconds = Math.max(0, (now - stats.startedAt) / 1000);
    const recent = stats.frameTimes.filter((time) => now - time <= 2000);
    const recentCamera = stats.cameraFrameTimes.filter((time) => now - time <= 2000);
    const sustainedStart = stats.startedAt + WARMUP_MS;
    const sustainedFrames = stats.frameTimes.filter((time) => time >= sustainedStart).length;
    const sustainedSeconds = Math.max(0, (now - sustainedStart) / 1000);
    return {
      durationSeconds,
      frames: stats.frames,
      instantFps: recent.length > 1 ? recent.length / 2 : null,
      sustainedFps:
        sustainedSeconds >= 3
          ? sustainedFrames / sustainedSeconds
          : durationSeconds > 0 && stats.frames > 0
            ? stats.frames / durationSeconds
            : null,
      cameraFps: recentCamera.length > 1 ? recentCamera.length / 2 : null,
      p50Ms: percentile(stats.inferenceMs, 50),
      p95Ms: percentile(stats.inferenceMs, 95),
      averageMs: average(stats.inferenceMs),
      wristVisiblePercent:
        stats.frames > 0 ? (stats.wristVisibleFrames / stats.frames) * 100 : null,
      wristVisibilityAverage:
        stats.frames > 0 ? stats.wristVisibilitySum / stats.frames : null,
      posesSeen: stats.posesSeen,
    };
  }

  async function checkCache() {
    if (!('caches' in window)) {
      setCacheInfo('Este navegador não expõe Cache API; offline não confirmado.');
      return;
    }
    try {
      const keys: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) keys.push(request.url);
      }
      const modelCached = keys.some((url) => url.includes('pose_landmarker_'));
      const wasmCached = keys.some((url) => url.includes('tasks-vision') && url.includes('wasm'));
      const shellCached = keys.some((url) => url.includes('/ProjetoAI-LPO/') || url.endsWith('/'));
      setCacheInfo(
        `Cache: página ${shellCached ? 'sim' : 'não'} · modelo ${modelCached ? 'sim' : 'não'} · WASM ${wasmCached ? 'sim' : 'não'}. ` +
          (modelCached && wasmCached
            ? 'A próxima abertura tende a funcionar offline.'
            : 'Offline completo ainda não confirmado; abra uma vez com internet e rode a medição.'),
      );
    } catch {
      setCacheInfo('Não consegui conferir o cache neste navegador.');
    }
  }

  async function createLandmarker(modelName: ModelName) {
    const fileset = await withTimeout(
      FilesetResolver.forVisionTasks(WASM_URL),
      30000,
      'O motor de análise demorou demais para carregar. Confira a conexão e tente de novo.',
    );
    const base = {
      runningMode: 'VIDEO' as const,
      numPoses: 4,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: false,
    };
    try {
      const landmarker = await withTimeout(
        PoseLandmarker.createFromOptions(fileset, {
          ...base,
          baseOptions: { modelAssetPath: MODEL_URLS[modelName], delegate: 'GPU' },
        }),
        25000,
        'Delegate GPU não respondeu a tempo.',
      );
      return { landmarker, delegate: 'GPU' as DelegateName, note: null as string | null };
    } catch (gpuError) {
      setStatus('GPU indisponível neste navegador. Tentando CPU…');
      const landmarker = await withTimeout(
        PoseLandmarker.createFromOptions(fileset, {
          ...base,
          baseOptions: { modelAssetPath: MODEL_URLS[modelName], delegate: 'CPU' },
        }),
        30000,
        'O modelo de pose não carregou. Confira a conexão e tente de novo.',
      );
      return {
        landmarker,
        delegate: 'CPU' as DelegateName,
        note: `GPU falhou (${errorMessage(gpuError)}); usando CPU.`,
      };
    }
  }

  function drawSkeleton(landmarks: NormalizedLandmark[] | null) {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (!landmarks) return;
    context.lineWidth = Math.max(3, width / 320);
    context.strokeStyle = '#2dd4bf';
    context.fillStyle = '#f59e0b';
    for (const [a, b] of CONNECTIONS) {
      const pa = landmarks[a];
      const pb = landmarks[b];
      if (!pa || !pb) continue;
      context.beginPath();
      context.moveTo(pa.x * width, pa.y * height);
      context.lineTo(pb.x * width, pb.y * height);
      context.stroke();
    }
    for (const point of landmarks) {
      context.beginPath();
      context.arc(point.x * width, point.y * height, Math.max(3, width / 260), 0, Math.PI * 2);
      context.fill();
    }
    // Punhos em destaque: são a estimativa atual da barra.
    context.fillStyle = '#fb923c';
    for (const index of [15, 16]) {
      const point = landmarks[index];
      if (!point) continue;
      context.beginPath();
      context.arc(point.x * width, point.y * height, Math.max(6, width / 150), 0, Math.PI * 2);
      context.fill();
    }
  }

  function choosePerson(poses: NormalizedLandmark[][]): NormalizedLandmark[] | null {
    if (!poses.length) return null;
    const locked = lockedRef.current;
    let best: NormalizedLandmark[] | null = null;
    let bestScore = -Infinity;
    let bestCentroid: { x: number; y: number } | null = null;
    for (const pose of poses) {
      const { centroid, area } = centroidAndArea(pose);
      const distance = locked
        ? Math.hypot(centroid.x - locked.x, centroid.y - locked.y)
        : 0;
      const score = area - distance * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = pose;
        bestCentroid = centroid;
      }
    }
    if (bestCentroid) lockedRef.current = bestCentroid;
    return best;
  }

  function loop() {
    if (!runningRef.current) return;
    const video = videoRef.current;
    const landmarker = landmarkerRef.current;
    if (video && landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) {
      lastVideoTimeRef.current = video.currentTime;
      const timestamp = Math.max(performance.now(), lastTimestampRef.current + 1);
      lastTimestampRef.current = timestamp;
      try {
        const started = performance.now();
        const result = landmarker.detectForVideo(video, timestamp);
        const finished = performance.now();
        const stats = statsRef.current;
        stats.frames += 1;
        stats.inferenceMs.push(finished - started);
        if (stats.inferenceMs.length > 20000) stats.inferenceMs.splice(0, 5000);
        stats.frameTimes.push(finished);
        if (stats.frameTimes.length > 20000) stats.frameTimes.splice(0, 5000);
        stats.posesSeen = Math.max(stats.posesSeen, result.landmarks.length);
        const person = choosePerson(result.landmarks);
        const leftWrist = person?.[15];
        const rightWrist = person?.[16];
        const leftVisibility = leftWrist?.visibility ?? 0;
        const rightVisibility = rightWrist?.visibility ?? 0;
        const wristsVisible =
          Boolean(leftWrist && rightWrist) &&
          leftVisibility >= 0.5 &&
          rightVisibility >= 0.5 &&
          leftWrist!.x >= 0 && leftWrist!.x <= 1 && leftWrist!.y >= 0 && leftWrist!.y <= 1 &&
          rightWrist!.x >= 0 && rightWrist!.x <= 1 && rightWrist!.y >= 0 && rightWrist!.y <= 1;
        if (wristsVisible) stats.wristVisibleFrames += 1;
        stats.wristVisibilitySum += (leftVisibility + rightVisibility) / 2;
        drawSkeleton(person);
      } catch (loopError) {
        runningRef.current = false;
        setPhase('error');
        setError(`A análise parou durante a medição: ${errorMessage(loopError)}`);
        return;
      }
    }
    rafRef.current = requestAnimationFrame(loop);
  }

  async function requestWakeLock() {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      wakeLockRef.current = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      wakeLockRef.current = null;
    }
  }

  async function start() {
    setError(null);
    setCopyInfo(null);
    setPhase('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador não oferece acesso à câmera. Abra o link no Safari do iPhone.');
      }
      setStatus('Pedindo a câmera traseira…');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 60, max: 60 },
        },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('A área de vídeo não estava pronta. Recarregue a página.');
      video.srcObject = stream;
      await video.play();
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings();
      setTrackInfo(
        settings
          ? `${settings.width ?? '—'}×${settings.height ?? '—'} · câmera ${formatNumber(settings.frameRate ?? null, 0)} fps` +
              (settings.facingMode ? ` · ${settings.facingMode}` : '')
          : '—',
      );
      const videoWithCallback = video as HTMLVideoElement & {
        requestVideoFrameCallback?: (callback: () => void) => number;
      };
      if (videoWithCallback.requestVideoFrameCallback) {
        const onCameraFrame = () => {
          if (!runningRef.current && !streamRef.current) return;
          statsRef.current.cameraFrameTimes.push(performance.now());
          if (statsRef.current.cameraFrameTimes.length > 20000) {
            statsRef.current.cameraFrameTimes.splice(0, 5000);
          }
          videoWithCallback.requestVideoFrameCallback?.(onCameraFrame);
        };
        videoWithCallback.requestVideoFrameCallback(onCameraFrame);
      }

      setStatus(`Carregando modelo ${model}…`);
      const created = await createLandmarker(model);
      landmarkerRef.current?.close();
      landmarkerRef.current = created.landmarker;
      setDelegate(created.delegate);
      setDelegateNote(created.note);

      statsRef.current = newStats(performance.now());
      lockedRef.current = null;
      lastVideoTimeRef.current = -1;
      lastTimestampRef.current = 0;
      setSnapshot(EMPTY_SNAPSHOT);
      runningRef.current = true;
      setPhase('running');
      setStatus('Medindo. Fique de corpo inteiro no quadro e mexa-se como num levantamento.');
      void requestWakeLock();
      loop();
      window.setTimeout(() => void checkCache(), 1500);
    } catch (startError) {
      runningRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setPhase('error');
      setError(errorMessage(startError));
      setStatus('Não consegui iniciar a medição.');
    }
  }

  function stop() {
    runningRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
    drawSkeleton(null);
    setSnapshot(takeSnapshot());
    setPhase('idle');
    setStatus('Medição encerrada. Copie o resultado ou inicie de novo.');
    void checkCache();
  }

  function restartMeasurement() {
    statsRef.current = newStats(performance.now());
    lockedRef.current = null;
    setSnapshot(EMPTY_SNAPSHOT);
    setCopyInfo(null);
    setStatus('Medição reiniciada. Meta: 3 minutos contínuos.');
  }

  async function changeModel(next: ModelName) {
    setModel(next);
    if (phase !== 'running') return;
    setStatus(`Trocando para o modelo ${next}…`);
    try {
      const created = await createLandmarker(next);
      landmarkerRef.current?.close();
      landmarkerRef.current = created.landmarker;
      setDelegate(created.delegate);
      setDelegateNote(created.note);
      restartMeasurement();
      setStatus(`Modelo ${next} ativo. Medição reiniciada.`);
    } catch (modelError) {
      setError(`Não consegui carregar o modelo ${next}: ${errorMessage(modelError)}`);
    }
  }

  function resultText() {
    const current = takeSnapshot();
    const currentVerdict = evaluateVerdict({
      durationSeconds: current.durationSeconds,
      frames: current.frames,
      sustainedFps: current.sustainedFps,
      p95Ms: current.p95Ms,
      wristVisiblePercent: current.wristVisiblePercent,
    });
    return [
      'ProjetoAI LPO — prova de conceito PWA',
      `Aparelho/navegador: ${navigator.userAgent}`,
      `Modo: ${standalone ? 'tela inicial (standalone)' : 'aba do navegador'}`,
      `Modelo: ${model} · Delegate: ${delegate ?? '—'}${delegateNote ? ` (${delegateNote})` : ''}`,
      `Câmera: ${trackInfo}`,
      `Duração: ${formatDuration(current.durationSeconds)} · Quadros analisados: ${current.frames}`,
      `FPS inferência instantâneo: ${formatNumber(current.instantFps)} · sustentado: ${formatNumber(current.sustainedFps)} · câmera: ${formatNumber(current.cameraFps)}`,
      `Inferência média: ${formatNumber(current.averageMs)} ms · p50: ${formatNumber(current.p50Ms)} ms · p95: ${formatNumber(current.p95Ms)} ms`,
      `Punhos visíveis: ${formatNumber(current.wristVisiblePercent)}% · visibilidade média: ${formatNumber(current.wristVisibilityAverage, 2)}`,
      `Pessoas detectadas (máx.): ${current.posesSeen}`,
      `Veredito: ${currentVerdict.label} — ${currentVerdict.detail}`,
      cacheInfo,
    ].join('\n');
  }

  async function copyResult() {
    const text = resultText();
    try {
      await navigator.clipboard.writeText(text);
      setCopyInfo('Resultado copiado. Cole na conversa para enviar.');
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopyInfo('Resultado copiado. Cole na conversa para enviar.');
    }
  }

  useEffect(() => {
    void checkCache();
    const interval = window.setInterval(() => {
      if (runningRef.current) setSnapshot(takeSnapshot());
    }, 500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && runningRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      runningRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      landmarkerRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const progress = Math.min(100, (snapshot.durationSeconds / GOAL_SECONDS) * 100);

  return (
    <main className="page">
      <header className="hero">
        <div className="plate" aria-hidden="true"><span>25</span></div>
        <div>
          <p className="kicker">ProjetoAI LPO · prova de conceito</p>
          <h1>Teste de desempenho no iPhone</h1>
          <p className="lead">
            Esta página mede se o Safari sustenta a análise de pose rápida o bastante para
            trajetória e velocidade da barra. Nenhum vídeo é gravado ou enviado: tudo roda
            neste aparelho.
          </p>
        </div>
      </header>

      <section className="card instructions">
        <h2>Como testar</h2>
        <ol>
          <li>Abra este link no <strong>Safari</strong> do iPhone.</li>
          <li>Para testar como app, toque em Compartilhar → <strong>Adicionar à Tela de Início</strong> e abra pelo ícone.</li>
          <li>Toque em iniciar, permita a câmera e fique de corpo inteiro no quadro, de lado se possível.</li>
          <li>Deixe medindo por <strong>3 minutos</strong>, mexendo-se como num levantamento. Depois copie o resultado e envie.</li>
        </ol>
        <p className="muted">
          Modo atual: {standalone ? 'tela inicial (standalone)' : 'aba do navegador'}. {cacheInfo}
        </p>
      </section>

      <section className="card stage-card">
        <div className="stage">
          <video ref={videoRef} playsInline muted autoPlay />
          <canvas ref={canvasRef} />
          {phase !== 'running' && (
            <div className="stage-empty">
              <strong>{phase === 'starting' ? 'Iniciando…' : 'Câmera desligada'}</strong>
              <span>{status}</span>
            </div>
          )}
          {phase === 'running' && (
            <div className="stage-badge">
              {formatNumber(snapshot.instantFps, 0)} fps · {delegate ?? '—'} · {model}
            </div>
          )}
        </div>

        <div className="controls">
          <label>
            Modelo
            <select
              value={model}
              onChange={(event) => void changeModel(event.target.value as ModelName)}
              disabled={phase === 'starting'}
            >
              <option value="full">Full (mais preciso)</option>
              <option value="lite">Lite (mais leve)</option>
            </select>
          </label>
          {phase !== 'running' ? (
            <button className="primary" onClick={() => void start()} disabled={phase === 'starting'}>
              {phase === 'starting' ? 'Iniciando…' : 'Iniciar câmera e medição'}
            </button>
          ) : (
            <>
              <button onClick={restartMeasurement}>Reiniciar medição</button>
              <button className="danger" onClick={stop}>Encerrar</button>
            </>
          )}
          <button onClick={() => void copyResult()} disabled={snapshot.frames === 0}>
            Copiar resultado
          </button>
        </div>

        <p className="status" role="status">{status}</p>
        {delegateNote && <p className="notice">{delegateNote}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {copyInfo && <p className="success">{copyInfo}</p>}

        <div className="progress" aria-label={`Progresso da medição: ${formatDuration(snapshot.durationSeconds)} de 3 minutos`}>
          <div style={{ width: `${progress}%` }} />
        </div>
        <p className="muted">
          Tempo medido: {formatDuration(snapshot.durationSeconds)} / 3:00 · Câmera: {trackInfo}
        </p>
      </section>

      <section className={`card verdict verdict-${verdict.status}`}>
        <p className="kicker">Veredito pelos critérios do estudo</p>
        <h2>{verdict.label}</h2>
        <p>{verdict.detail}</p>
        <p className="muted">
          Critérios: fps sustentado ≥ 24 (ideal ≥ 30), p95 ≤ 50 ms e punhos visíveis ≥ 90%.
          O veredito final é o número medido no iPhone real, de preferência um modelo intermediário.
        </p>
      </section>

      <section className="metrics" aria-label="Métricas da medição">
        <Metric label="FPS inferência" value={formatNumber(snapshot.instantFps)} hint="últimos 2 s" />
        <Metric label="FPS sustentado" value={formatNumber(snapshot.sustainedFps)} hint="após aquecimento" />
        <Metric label="FPS câmera" value={formatNumber(snapshot.cameraFps)} hint="quadros do vídeo" />
        <Metric label="Quadros" value={String(snapshot.frames)} hint="analisados" />
        <Metric label="Inferência p50" value={`${formatNumber(snapshot.p50Ms)} ms`} hint={`média ${formatNumber(snapshot.averageMs)} ms`} />
        <Metric label="Inferência p95" value={`${formatNumber(snapshot.p95Ms)} ms`} hint="máximo do critério: 50" />
        <Metric label="Punhos visíveis" value={`${formatNumber(snapshot.wristVisiblePercent)}%`} hint={`visibilidade ${formatNumber(snapshot.wristVisibilityAverage, 2)}`} />
        <Metric label="Pessoas" value={String(snapshot.posesSeen)} hint="máx. detectado; trava em 1" />
      </section>

      <footer className="footer">
        Prova de conceito isolada em <code>web/</code>. Não altera o aplicativo Android nem o APK.
        Modelo e motor de análise são baixados de fontes oficiais na primeira abertura e podem
        ficar em cache para uso offline.
      </footer>
    </main>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <article className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </article>
  );
}

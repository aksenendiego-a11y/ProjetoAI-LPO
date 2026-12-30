import '@yosefsabag/mediapipe-pose';

// Expõe no TypeScript o que o plugin de prebuild adiciona à biblioteca:
// caminho local do modelo, mensagem exata do erro nativo e a anilha
// detectada automaticamente no quadro (centro normalizado como os
// landmarks, raio normalizado pela altura do quadro).
declare module '@yosefsabag/mediapipe-pose' {
  interface PoseCameraViewProps {
    poseModelPath?: string | null;
  }

  interface PoseFailure {
    message?: string;
  }

  interface PosePlate {
    x: number;
    y: number;
    radius: number;
    confidence: number;
    locked: boolean;
  }

  interface PoseFrame {
    plate?: PosePlate | null;
  }
}

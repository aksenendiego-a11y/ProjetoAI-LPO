import '@yosefsabag/mediapipe-pose';

// Expõe no TypeScript o que o plugin de prebuild adiciona à biblioteca:
// caminho local do modelo e mensagem exata do erro nativo.
declare module '@yosefsabag/mediapipe-pose' {
  interface PoseCameraViewProps {
    poseModelPath?: string | null;
  }

  interface PoseFailure {
    message?: string;
  }
}

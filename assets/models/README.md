# Modelos de pose

Os arquivos `pose_landmarker_full.task` e `pose_landmarker_lite.task`
são os modelos oficiais float16 (versão 1) do Google MediaPipe Pose
Landmarker. Eles não ficam no git (binários grandes): rode
`npm run modelos` localmente; no CI, o workflow baixa antes do build.

No app, o modelo é copiado para um arquivo local e aberto por esse
caminho, em vez de depender do asset interno da biblioteca.

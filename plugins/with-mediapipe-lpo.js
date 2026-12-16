const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

// Ajustes nativos necessários para o MediaPipe funcionar no APK
// release (lições do ProjetoAI principal, validadas no aparelho):
//
// 1. O bundle .task precisa ficar armazenado sem compressão dentro do
//    APK, senão o MediaPipe não consegue abri-lo como arquivo mapeável.
// 2. Em release, o R8 renomeia campos do protobuf-lite que o
//    MediaPipe lê por reflexão e quebra o logger do Flogger, que
//    identifica o chamador pelo nome do pacote. As regras ProGuard
//    abaixo preservam MediaPipe, protobuf e Flogger.
// 3. A biblioteca comunitária não expõe no JS o caminho local do
//    modelo nem a mensagem do erro nativo de inicialização. O patch
//    no prebuild expõe poseModelPath e a mensagem exata do erro, e
//    garante que falha de inicialização vire mensagem na tela em vez
//    de derrubar o app (Throwable, não só Exception).

const REGRAS_PROGUARD = `
# MediaPipe + protobuf-lite: campos lidos por reflexão em release.
-keepattributes Signature,RuntimeVisibleAnnotations,RuntimeVisibleParameterAnnotations,AnnotationDefault
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-keep class com.google.common.flogger.** { *; }
-keep class * extends com.google.protobuf.GeneratedMessageLite { *; }
-keepclassmembers class * extends com.google.protobuf.GeneratedMessageLite {
    <fields>;
}
-dontwarn com.google.mediapipe.**
-dontwarn com.google.protobuf.**
-dontwarn com.google.common.flogger.**
`;

function trocar(conteudo, de, para, arquivo) {
  if (conteudo.includes(para)) return conteudo;
  if (!conteudo.includes(de)) {
    throw new Error(`Patch do MediaPipe não achou o trecho esperado em ${arquivo}.`);
  }
  return conteudo.replace(de, para);
}

function patchBiblioteca(projectRoot) {
  const base = path.join(projectRoot, 'node_modules', '@yosefsabag', 'mediapipe-pose');

  const kotlinPath = path.join(
    base,
    'android/src/main/java/expo/modules/mediapipepose/ExpoMediaPipePoseView.kt',
  );
  let kotlin = fs.readFileSync(kotlinPath, 'utf8');
  kotlin = trocar(
    kotlin,
    `            } catch (_: Exception) {
                emitFailure("modelInitialization", token)
            }`,
    `            } catch (error: Throwable) {
                emitFailure("modelInitialization", token, error)
            }`,
    kotlinPath,
  );
  kotlin = trocar(
    kotlin,
    '    private fun emitFailure(code: String, token: Int) {',
    '    private fun emitFailure(code: String, token: Int, error: Throwable? = null) {',
    kotlinPath,
  );
  kotlin = trocar(
    kotlin,
    '            onInferenceError(mapOf("code" to code))',
    `            onInferenceError(
                mapOf(
                    "code" to code,
                    "message" to (error?.let {
                        it.javaClass.name + ": " + (it.message ?: "sem mensagem") +
                            (it.cause?.let { cause ->
                                " | causa: " + cause.javaClass.name + ": " +
                                    (cause.message ?: "sem mensagem")
                            } ?: "")
                    } ?: ""),
                )
            )`,
    kotlinPath,
  );
  fs.writeFileSync(kotlinPath, kotlin);

  const jsPath = path.join(base, 'build/camera/pose-camera-view.js');
  let js = fs.readFileSync(jsPath, 'utf8');
  js = trocar(
    js,
    'poseModel = "full", poseDelegate = "gpu",',
    'poseModel = "full", poseModelPath = null, poseDelegate = "gpu",',
    jsPath,
  );
  js = trocar(
    js,
    `    function reportFailure(reason) {
        const isListenerMissing = onPoseFailure == null;
        if (isListenerMissing)
            return;
        onPoseFailure({ reason });
    }`,
    `    function reportFailure(reason, message) {
        const isListenerMissing = onPoseFailure == null;
        if (isListenerMissing)
            return;
        onPoseFailure({ reason, message });
    }`,
    jsPath,
  );
  js = trocar(
    js,
    '        reportFailure(reason);\n    }\n    const previewFrameRate = 30;',
    `        const message = errorEvent.nativeEvent && errorEvent.nativeEvent.message;
        reportFailure(reason, typeof message === "string" ? message : undefined);
    }
    const previewFrameRate = 30;`,
    jsPath,
  );
  js = trocar(
    js,
    'poseModelVariant: poseSettings.poseModel, poseDelegate:',
    'poseModelVariant: poseSettings.poseModel, poseModelAssetPath: poseModelPath, poseDelegate:',
    jsPath,
  );
  fs.writeFileSync(jsPath, js);
}

function regrasProguard(platformProjectRoot) {
  const proguardPath = path.join(platformProjectRoot, 'app', 'proguard-rules.pro');
  const atual = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : '';
  if (!atual.includes('-keep class com.google.mediapipe.**')) {
    fs.writeFileSync(proguardPath, `${atual.trimEnd()}\n${REGRAS_PROGUARD}`);
  }
}

function withMediaPipeLpo(config) {
  config = withAppBuildGradle(config, (gradleConfig) => {
    const contents = gradleConfig.modResults.contents;
    if (contents.includes("noCompress += ['task']")) return gradleConfig;
    if (!/^android\s*\{/m.test(contents)) {
      throw new Error('Não encontrei o bloco android no build.gradle do app.');
    }
    gradleConfig.modResults.contents = contents.replace(
      /^android\s*\{/m,
      "android {\n    androidResources {\n        noCompress += ['task']\n    }",
    );
    return gradleConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      patchBiblioteca(modConfig.modRequest.projectRoot);
      regrasProguard(modConfig.modRequest.platformProjectRoot);
      return modConfig;
    },
  ]);

  return config;
}

module.exports = withMediaPipeLpo;

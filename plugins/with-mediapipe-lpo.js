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
// 4. Detecção automática da anilha (PlateTracker.kt, injetado nas
//    fontes Android da biblioteca): o centro da anilha vira o ponto
//    da barra, porque a anilha esconde o pulso durante o levantamento
//    e a estimativa pelos punhos quebra. O rastreador roda no quadro
//    já em pé, antes de o bitmap ser reciclado, e o resultado vai no
//    metadata ("plate") até o JS. Falha do rastreador nunca derruba
//    a análise corporal: emite sem anilha.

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

// Código do rastreador da anilha, escrito nas fontes Android da
// biblioteca a cada prebuild (sobrescreve sempre, idempotente).
const KOTLIN_ANILHA = `package expo.modules.mediapipepose

import android.graphics.Bitmap
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

// Detecção e rastreamento automáticos da anilha maior, de lado.
//
// A anilha é um círculo grande (45 cm nas bumper) e o centro dela é o
// ponto da barra: trajetória, velocidade e altura saem daí, sem
// depender do pulso, que a própria anilha esconde durante o
// levantamento.
//
// Método, sem modelo de IA: imagem reduzida para ~320 px de largura,
// gradientes de Sobel e votação por simetria radial (cada borda forte
// vota nos centros possíveis ao longo da direção do gradiente, para
// cada raio plausível). O pico de votos vira candidato e só trava
// depois de consistente em alguns quadros seguidos, com nota alta de
// alinhamento radial das bordas no círculo. Travado, segue o centro
// com predição de velocidade e busca local; se a nota cair, alarga a
// busca e, após ~1,5 s sem reencontrar, destrava e procura de novo
// perto dos punhos. Nunca emite chute de baixa confiança como
// travado: a confiança emitida é a nota real do círculo.
//
// Limiares de borda calibrados offline contra vídeo real de anilha
// preta sobre piso escuro (pior caso): a borda dela é fraquíssima
// (magnitude de Sobel ~20-50 na imagem reduzida), então votar só em
// borda forte (>= 90) nunca travava. Com voto >= 30, nota contando
// borda >= 20 e saturação em 90, o mesmo algoritmo travou e seguiu
// o levantamento inteiro nesse vídeo; a trava continua exigindo
// nota >= 0.42 consistente e o seguimento, nota >= 0.35.
internal class PlateTracker {
    private var travado = false
    private var centroX = 0f
    private var centroY = 0f
    private var raio = 0f
    private var velX = 0f
    private var velY = 0f
    private var ultimoVistoMs = 0L
    private var ultimoMs = 0L

    private var candidatoX = 0f
    private var candidatoY = 0f
    private var candidatoRaio = 0f
    private var candidatoQuadros = 0

    // Buffers reutilizados entre quadros (só a thread do analisador usa).
    private var largura = 0
    private var altura = 0
    private var cinza = FloatArray(0)
    private var gradX = FloatArray(0)
    private var gradY = FloatArray(0)
    private var gradMag = FloatArray(0)

    fun update(
        bitmap: Bitmap,
        dicaX: Float?,
        dicaY: Float?,
        timestampMs: Long,
    ): Map<String, Any>? {
        if (bitmap.width < 80 || bitmap.height < 80) return null
        preparar(bitmap)
        val dtQuadros = if (ultimoMs > 0L) {
            ((timestampMs - ultimoMs) / 33f).coerceIn(0.5f, 3f)
        } else {
            1f
        }
        ultimoMs = timestampMs
        return if (travado) {
            seguir(timestampMs, dtQuadros)
        } else {
            adquirir(dicaX, dicaY, timestampMs)
        }
    }

    private fun preparar(bitmap: Bitmap) {
        val w = 320
        val h = max(80, bitmap.height * w / bitmap.width)
        val reduzido = Bitmap.createScaledBitmap(bitmap, w, h, true)
        val pixels = IntArray(w * h)
        reduzido.getPixels(pixels, 0, w, 0, 0, w, h)
        if (reduzido !== bitmap) reduzido.recycle()
        if (w != largura || h != altura) {
            largura = w
            altura = h
            cinza = FloatArray(w * h)
            gradX = FloatArray(w * h)
            gradY = FloatArray(w * h)
            gradMag = FloatArray(w * h)
        }
        for (i in pixels.indices) {
            val cor = pixels[i]
            cinza[i] = 0.2126f * ((cor shr 16) and 255) +
                0.7152f * ((cor shr 8) and 255) +
                0.0722f * (cor and 255)
        }
        // Desfoque 3x3 simples para o ruído não virar borda falsa.
        val borrado = FloatArray(w * h)
        for (y in 0 until h) {
            val yCima = max(0, y - 1) * w
            val yMeio = y * w
            val yBaixo = min(h - 1, y + 1) * w
            for (x in 0 until w) {
                val xEsq = max(0, x - 1)
                val xDir = min(w - 1, x + 1)
                borrado[yMeio + x] = (
                    cinza[yCima + xEsq] + cinza[yCima + x] + cinza[yCima + xDir] +
                        cinza[yMeio + xEsq] + cinza[yMeio + x] + cinza[yMeio + xDir] +
                        cinza[yBaixo + xEsq] + cinza[yBaixo + x] + cinza[yBaixo + xDir]
                    ) / 9f
            }
        }
        cinza = borrado
        for (y in 1 until h - 1) {
            val linha = y * w
            for (x in 1 until w - 1) {
                val i = linha + x
                val gx = -cinza[i - w - 1] - 2f * cinza[i - 1] - cinza[i + w - 1] +
                    cinza[i - w + 1] + 2f * cinza[i + 1] + cinza[i + w + 1]
                val gy = -cinza[i - w - 1] - 2f * cinza[i - w] - cinza[i - w + 1] +
                    cinza[i + w - 1] + 2f * cinza[i + w] + cinza[i + w + 1]
                gradX[i] = gx
                gradY[i] = gy
                gradMag[i] = hypot(gx, gy)
            }
        }
    }

    // Nota do círculo: fração ponderada dos ângulos amostrados com
    // borda forte e gradiente alinhado à direção radial no raio.
    private fun nota(cx: Float, cy: Float, r: Float): Float {
        val amostras = 36
        var soma = 0f
        for (i in 0 until amostras) {
            val angulo = i * 2.0 * Math.PI / amostras
            val cosA = cos(angulo).toFloat()
            val sinA = sin(angulo).toFloat()
            val x = (cx + r * cosA).roundToInt()
            val y = (cy + r * sinA).roundToInt()
            if (x < 1 || x >= largura - 1 || y < 1 || y >= altura - 1) continue
            val indice = y * largura + x
            val mag = gradMag[indice]
            if (mag < 20f) continue
            val alinhamento = abs((gradX[indice] * cosA + gradY[indice] * sinA) / mag)
            soma += min(1f, mag / 90f) * alinhamento * alinhamento
        }
        return soma / amostras
    }

    // Sobe a nota mexendo centro e raio em passos cada vez menores.
    private fun refinar(cx0: Float, cy0: Float, r0: Float): FloatArray {
        var cx = cx0
        var cy = cy0
        var r = r0
        var melhor = nota(cx, cy, r)
        val raioMin = altura * 0.035f
        val raioMax = altura * 0.18f
        var passo = 8f
        while (passo >= 1f) {
            var melhorou = true
            var voltas = 0
            while (melhorou && voltas < 6) {
                melhorou = false
                voltas += 1
                val tentativas = arrayOf(
                    floatArrayOf(cx + passo, cy, r),
                    floatArrayOf(cx - passo, cy, r),
                    floatArrayOf(cx, cy + passo, r),
                    floatArrayOf(cx, cy - passo, r),
                    floatArrayOf(cx, cy, (r * (1f + passo / 100f)).coerceIn(raioMin, raioMax)),
                    floatArrayOf(cx, cy, (r * (1f - passo / 100f)).coerceIn(raioMin, raioMax)),
                )
                for (t in tentativas) {
                    val n = nota(t[0], t[1], t[2])
                    if (n > melhor) {
                        melhor = n
                        cx = t[0]
                        cy = t[1]
                        r = t[2]
                        melhorou = true
                    }
                }
            }
            passo /= 2f
        }
        return floatArrayOf(cx, cy, r, melhor)
    }

    private fun adquirir(dicaX: Float?, dicaY: Float?, timestampMs: Long): Map<String, Any>? {
        // Sem pessoa no quadro não há onde procurar: a anilha fica
        // perto das mãos de quem levanta.
        if (dicaX == null || dicaY == null) {
            candidatoQuadros = 0
            return null
        }
        val hx = dicaX * largura
        val hy = dicaY * altura
        val alcance = altura * 0.35f
        val raios = ArrayList<Float>()
        var r = altura * 0.04f
        while (r <= altura * 0.16f) {
            raios.add(r)
            r *= 1.14f
        }
        // Acumulador de votos em grade de 2 px, um plano por raio.
        val gradeW = largura / 2
        val gradeH = altura / 2
        val votos = FloatArray(raios.size * gradeW * gradeH)
        var y = 1
        while (y < altura - 1) {
            var x = 1
            while (x < largura - 1) {
                val indice = y * largura + x
                val mag = gradMag[indice]
                if (mag >= 30f) {
                    val ux = gradX[indice] / mag
                    val uy = gradY[indice] / mag
                    val peso = min(1f, mag / 300f)
                    for (ri in raios.indices) {
                        val raioVoto = raios[ri]
                        for (sinal in intArrayOf(1, -1)) {
                            val cx = x + sinal * raioVoto * ux
                            val cy = y + sinal * raioVoto * uy
                            if (hypot(cx - hx, cy - hy) > alcance) continue
                            val gx = (cx / 2f).roundToInt()
                            val gy = (cy / 2f).roundToInt()
                            if (gx < 0 || gx >= gradeW || gy < 0 || gy >= gradeH) continue
                            votos[(ri * gradeH + gy) * gradeW + gx] += peso
                        }
                    }
                }
                x += 2
            }
            y += 2
        }
        var melhorIndice = -1
        var melhorVotos = 0f
        for (i in votos.indices) {
            if (votos[i] > melhorVotos) {
                melhorVotos = votos[i]
                melhorIndice = i
            }
        }
        if (melhorIndice < 0) {
            candidatoQuadros = 0
            return null
        }
        val plano = gradeW * gradeH
        val ri = melhorIndice / plano
        val resto = melhorIndice % plano
        val inicialX = (resto % gradeW) * 2f
        val inicialY = (resto / gradeW) * 2f
        val refinado = refinar(inicialX, inicialY, raios[ri])
        val notaFinal = refinado[3]
        if (notaFinal < 0.42f) {
            candidatoQuadros = 0
            return null
        }
        // Consistência: o mesmo círculo em quadros seguidos antes de
        // travar, para um objeto redondo qualquer não virar "anilha".
        val perto = candidatoQuadros > 0 &&
            hypot(refinado[0] - candidatoX, refinado[1] - candidatoY) <= max(8f, refinado[2] * 0.4f) &&
            refinado[2] / candidatoRaio in 0.74f..1.35f
        candidatoQuadros = if (perto) candidatoQuadros + 1 else 1
        candidatoX = refinado[0]
        candidatoY = refinado[1]
        candidatoRaio = refinado[2]
        if (candidatoQuadros >= 3) {
            travado = true
            centroX = refinado[0]
            centroY = refinado[1]
            raio = refinado[2]
            velX = 0f
            velY = 0f
            ultimoVistoMs = timestampMs
            return payload(notaFinal, true)
        }
        return payload(notaFinal, false)
    }

    private fun seguir(timestampMs: Long, dtQuadros: Float): Map<String, Any>? {
        val previstoX = centroX + velX * dtQuadros
        val previstoY = centroY + velY * dtQuadros
        val perdidoMs = timestampMs - ultimoVistoMs
        // Janela cresce com o tempo entre quadros: em taxa baixa a
        // anilha anda mais por quadro (validado no vídeo de referência).
        val fatorDt = dtQuadros.coerceIn(1f, 2.5f)
        val janela = if (perdidoMs > 200L) {
            max(24f, raio * 0.9f) * fatorDt
        } else {
            max(10f, raio * 0.45f) * fatorDt
        }
        val passo = max(2f, raio / 18f)
        var melhorX = previstoX
        var melhorY = previstoY
        var melhorRaio = raio
        var melhorNota = -1f
        var dy = -janela
        while (dy <= janela) {
            var dx = -janela
            while (dx <= janela) {
                for (fator in floatArrayOf(0.92f, 1f, 1.08f)) {
                    val r = (raio * fator).coerceIn(altura * 0.035f, altura * 0.18f)
                    val n = nota(previstoX + dx, previstoY + dy, r)
                    if (n > melhorNota) {
                        melhorNota = n
                        melhorX = previstoX + dx
                        melhorY = previstoY + dy
                        melhorRaio = r
                    }
                }
                dx += passo
            }
            dy += passo
        }
        val refinado = refinar(melhorX, melhorY, melhorRaio)
        if (refinado[3] >= 0.35f) {
            val deslocX = (refinado[0] - centroX) / dtQuadros
            val deslocY = (refinado[1] - centroY) / dtQuadros
            val teto = altura * 0.08f
            velX = (velX * 0.55f + deslocX * 0.45f).coerceIn(-teto, teto)
            velY = (velY * 0.55f + deslocY * 0.45f).coerceIn(-teto, teto)
            centroX = refinado[0]
            centroY = refinado[1]
            raio = raio * 0.75f + refinado[2] * 0.25f
            ultimoVistoMs = timestampMs
            return payload(refinado[3], true)
        }
        // Perdeu neste quadro: segue pela predição com a nota real
        // (baixa) por até ~1,5 s; depois destrava e procura de novo.
        centroX = previstoX
        centroY = previstoY
        velX *= 0.9f
        velY *= 0.9f
        if (perdidoMs > 1500L) {
            travado = false
            candidatoQuadros = 0
            return null
        }
        return payload(refinado[3].coerceAtLeast(0f), true)
    }

    private fun payload(confianca: Float, estaTravado: Boolean): Map<String, Any> {
        val x = if (estaTravado) centroX else candidatoX
        val y = if (estaTravado) centroY else candidatoY
        val r = if (estaTravado) raio else candidatoRaio
        return mapOf(
            "x" to (x / largura).toDouble(),
            "y" to (y / altura).toDouble(),
            "radius" to (r / altura).toDouble(),
            "confidence" to confianca.toDouble(),
            "locked" to estaTravado,
        )
    }
}
`;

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

  // Anilha: injeta o rastreador e liga no analisador de quadros.
  const anilhaPath = path.join(
    base,
    'android/src/main/java/expo/modules/mediapipepose/PlateTracker.kt',
  );
  fs.writeFileSync(anilhaPath, KOTLIN_ANILHA);
  kotlin = fs.readFileSync(kotlinPath, 'utf8');
  kotlin = trocar(
    kotlin,
    '        val frameTiming = PoseFrameTiming()',
    `        val frameTiming = PoseFrameTiming()
        val plateTracker = PlateTracker()`,
    kotlinPath,
  );
  kotlin = trocar(
    kotlin,
    '                val metadata =',
    `                // Centro da anilha detectado automaticamente; a dica
                // é o ponto médio dos punhos da maior pessoa no quadro.
                // Falha do rastreador emite sem anilha, nunca derruba
                // a análise corporal.
                val platePayload: Map<String, Any>? = try {
                    var hintX: Float? = null
                    var hintY: Float? = null
                    var maiorAltura = 0f
                    for (pose in inference.landmarks()) {
                        if (pose.size > 16) {
                            var minY = Float.MAX_VALUE
                            var maxY = -Float.MAX_VALUE
                            for (joint in pose) {
                                if (joint.y() < minY) minY = joint.y()
                                if (joint.y() > maxY) maxY = joint.y()
                            }
                            if (maxY - minY > maiorAltura) {
                                maiorAltura = maxY - minY
                                hintX = (pose[15].x() + pose[16].x()) / 2f
                                hintY = (pose[15].y() + pose[16].y()) / 2f
                            }
                        }
                    }
                    plateTracker.update(pixels, hintX, hintY, timestamp)
                } catch (_: Throwable) {
                    null
                }
                val metadata =`,
    kotlinPath,
  );
  kotlin = trocar(
    kotlin,
    `                        "poseModelSource" to
                            if (requested.modelPath == null) "bundled" else "local",
                    )`,
    `                        "poseModelSource" to
                            if (requested.modelPath == null) "bundled" else "local",
                        "plate" to platePayload,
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

  // Anilha: readCameraFrame passa o objeto validado (ou null).
  const framePath = path.join(base, 'build/landmarks/pose-frame.js');
  let frameJs = fs.readFileSync(framePath, 'utf8');
  // A função readPlate inserida abaixo muda o trecho seguinte ao
  // return, então a idempotência deste patch é pela marca do plate.
  if (!frameJs.includes('plate: readPlate')) {
    frameJs = trocar(
    frameJs,
    `        imageWidth: image.width,
        imageHeight: image.height,
        cameraFacing,
    };
}
function readLandmarkFrame`,
    `        imageWidth: image.width,
        imageHeight: image.height,
        cameraFacing,
        plate: readPlate(extra["plate"]),
    };
}
function readLandmarkFrame`,
      framePath,
    );
  }
  frameJs = trocar(
    frameJs,
    'function readLandmarkFrame(holder, timestampMs, cameraFacing) {',
    `function readPlate(candidate) {
    if (!isPlainObject(candidate))
        return null;
    const x = readFiniteNumber(candidate["x"]);
    const y = readFiniteNumber(candidate["y"]);
    const radius = readFiniteNumber(candidate["radius"]);
    const confidence = readFiniteNumber(candidate["confidence"]);
    if (x == null || y == null || radius == null || confidence == null)
        return null;
    if (radius <= 0 || radius > 0.5)
        return null;
    return {
        x,
        y,
        radius,
        confidence: Math.min(1, Math.max(0, confidence)),
        locked: candidate["locked"] === true,
    };
}
function readLandmarkFrame(holder, timestampMs, cameraFacing) {`,
    framePath,
  );
  fs.writeFileSync(framePath, frameJs);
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

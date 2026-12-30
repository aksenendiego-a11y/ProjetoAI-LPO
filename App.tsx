import {
  PoseCameraView,
  PoseSkeleton,
  requestCameraPermission,
  type CameraFacing,
  type PoseDelegate,
  type PoseFailure,
  type PoseFrame,
  type PoseModel,
  type PosePlate,
} from '@yosefsabag/mediapipe-pose';
import { Asset } from 'expo-asset';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';

import modeloCompleto from './assets/models/pose_landmarker_full.task';
import modeloLeve from './assets/models/pose_landmarker_lite.task';
import {
  analisarTentativaLpo,
  ORIENTACAO_CAMERA,
  pontoBarraAoVivo,
  ROTULOS_MOVIMENTO,
  selecionarPessoaLpo,
  type AnaliseLpo,
  type AncoraPessoaLpo,
  type AnilhaLpo,
  type MovimentoLpo,
  type QuadroLpo,
} from './src/lib/lpo';

const CORES = {
  navy: '#12263a',
  navy2: '#1b3a56',
  teal: '#0e9f8a',
  laranja: '#e86a2c',
  vermelho: '#c93b32',
  papel: '#f6f1e7',
  cartao: '#fffdf8',
  tinta: '#17242f',
  cinza: '#687684',
  linha: '#e3d9c8',
};

const MOVIMENTOS: { id: MovimentoLpo; descricao: string; cor: string; kg: string }[] = [
  { id: 'snatch', descricao: 'Arranco · câmera lateral', cor: CORES.vermelho, kg: '25' },
  { id: 'clean', descricao: 'Primeira parte do arremesso · lateral', cor: '#2563a8', kg: '20' },
  { id: 'jerk', descricao: 'Segundo tempo · diagonal de 45°', cor: '#d99a16', kg: '15' },
  { id: 'cleanJerk', descricao: 'Movimento completo · lateral', cor: CORES.vermelho, kg: '25' },
];

interface ConfiguracaoModelo {
  modelo: PoseModel;
  delegado: PoseDelegate;
  rotulo: string;
}

// Alguns aparelhos falham ao criar o MediaPipe com GPU: tenta CPU e,
// se ainda falhar, o modelo leve em CPU.
const CONFIGURACOES_MODELO: ConfiguracaoModelo[] = [
  { modelo: 'full', delegado: 'gpu', rotulo: 'modelo completo · GPU' },
  { modelo: 'full', delegado: 'cpu', rotulo: 'modelo completo · CPU' },
  { modelo: 'lite', delegado: 'cpu', rotulo: 'modelo leve · CPU' },
];

const ARQUIVOS_MODELO: Record<'full' | 'lite', number> = {
  full: modeloCompleto,
  lite: modeloLeve,
};

const MENSAGENS_FALHA: Record<PoseFailure['reason'], string> = {
  cameraPermission: 'A permissão da câmera não foi concedida.',
  modelLoad: 'Não consegui carregar o modelo de análise neste aparelho, nem no modo compatível.',
  cameraRuntime: 'A câmera parou durante a análise. Volte e abra a câmera novamente.',
  cameraConfiguration: 'Não consegui configurar a câmera deste aparelho.',
  inferenceRuntime: 'A análise falhou em um quadro. Confira a luz e tente novamente.',
  nativeViewInitialization: 'A câmera de análise não iniciou neste aparelho.',
  unreadableEvent: 'Recebi um quadro que não consegui interpretar.',
};

type Tela = 'inicio' | 'camera' | 'resultado';
type Permissao = 'desconhecida' | 'concedida' | 'negada';

function numero(valor: number | null | undefined, casas = 0): string {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return '—';
  return valor.toFixed(casas).replace('.', ',');
}

export default function App() {
  const [tela, setTela] = useState<Tela>('inicio');
  const [movimento, setMovimento] = useState<MovimentoLpo>('snatch');
  const [carga, setCarga] = useState('80');
  const [altura, setAltura] = useState('175');
  const [anilha, setAnilha] = useState('45');
  const [erroFormulario, setErroFormulario] = useState<string | null>(null);
  const [resultado, setResultado] = useState<AnaliseLpo | null>(null);

  const cargaKg = Number(carga.replace(',', '.'));
  const alturaCm = Number(altura.replace(',', '.'));
  const diametroAnilhaCm = Number(anilha.replace(',', '.'));

  function abrirCamera() {
    if (!cargaKg || cargaKg <= 0 || cargaKg > 400) {
      setErroFormulario('Informe a carga da barra em kg (ex.: 80).');
      return;
    }
    if (!alturaCm || alturaCm < 100 || alturaCm > 230) {
      setErroFormulario('Informe sua altura em cm (ex.: 175). Ela calibra a escala das medidas.');
      return;
    }
    if (!diametroAnilhaCm || diametroAnilhaCm < 20 || diametroAnilhaCm > 60) {
      setErroFormulario('Informe o diâmetro da anilha maior em cm (bumper = 45). Ele calibra a escala.');
      return;
    }
    setErroFormulario(null);
    setTela('camera');
  }

  return (
    <SafeAreaView style={estilos.raiz}>
      <StatusBar style="light" />
      {tela === 'inicio' && (
        <TelaInicio
          movimento={movimento}
          setMovimento={setMovimento}
          carga={carga}
          setCarga={setCarga}
          altura={altura}
          setAltura={setAltura}
          anilha={anilha}
          setAnilha={setAnilha}
          erro={erroFormulario}
          abrirCamera={abrirCamera}
        />
      )}
      {tela === 'camera' && (
        <TelaCamera
          movimento={movimento}
          cargaKg={cargaKg}
          alturaCm={alturaCm}
          diametroAnilhaCm={diametroAnilhaCm}
          voltar={() => setTela('inicio')}
          concluir={(analise) => {
            setResultado(analise);
            setTela('resultado');
          }}
        />
      )}
      {tela === 'resultado' && resultado && (
        <TelaResultado
          analise={resultado}
          novaTentativa={() => setTela('camera')}
          trocarMovimento={() => setTela('inicio')}
        />
      )}
    </SafeAreaView>
  );
}

function Cabecalho({ titulo, subtitulo }: { titulo: string; subtitulo: string }) {
  return (
    <View style={estilos.cabecalho}>
      <Text style={estilos.cabecalhoMarca}>PROJETOAI · LPO</Text>
      <Text style={estilos.cabecalhoTitulo}>{titulo}</Text>
      <Text style={estilos.cabecalhoSub}>{subtitulo}</Text>
    </View>
  );
}

interface PropsInicio {
  movimento: MovimentoLpo;
  setMovimento: (m: MovimentoLpo) => void;
  carga: string;
  setCarga: (v: string) => void;
  altura: string;
  setAltura: (v: string) => void;
  anilha: string;
  setAnilha: (v: string) => void;
  erro: string | null;
  abrirCamera: () => void;
}

function TelaInicio(props: PropsInicio) {
  return (
    <ScrollView contentContainerStyle={estilos.conteudo}>
      <Cabecalho titulo="Análise de LPO" subtitulo="Protótipo · Snatch e Clean & Jerk" />
      <Text style={estilos.pergunta}>Qual movimento vamos analisar?</Text>
      <Text style={estilos.textoCinza}>
        Escolha antes de filmar. Cada levantamento tem fases e critérios próprios.
      </Text>

      <View style={{ gap: 10, marginTop: 16 }}>
        {MOVIMENTOS.map((item) => {
          const ativo = props.movimento === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => props.setMovimento(item.id)}
              accessibilityRole="button"
              accessibilityLabel={`Analisar ${ROTULOS_MOVIMENTO[item.id]}`}
              style={[estilos.cartaoMovimento, ativo && estilos.cartaoMovimentoAtivo]}
            >
              <View style={[estilos.anilha, { backgroundColor: item.cor, borderColor: item.cor }]}>
                <Text style={estilos.anilhaTexto}>{item.kg}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={estilos.movimentoNome}>{ROTULOS_MOVIMENTO[item.id]}</Text>
                <Text style={estilos.textoCinza}>{item.descricao}</Text>
              </View>
              {ativo && <Text style={estilos.marcaAtiva}>✓</Text>}
            </Pressable>
          );
        })}
      </View>

      <View style={estilos.linhaInputs}>
        <View style={{ flex: 1 }}>
          <Text style={estilos.rotuloInput}>Carga da barra (kg)</Text>
          <TextInput
            value={props.carga}
            onChangeText={props.setCarga}
            keyboardType="decimal-pad"
            style={estilos.input}
            accessibilityLabel="Carga da barra em quilos"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={estilos.rotuloInput}>Sua altura (cm)</Text>
          <TextInput
            value={props.altura}
            onChangeText={props.setAltura}
            keyboardType="decimal-pad"
            style={estilos.input}
            accessibilityLabel="Sua altura em centímetros, para calibrar a escala"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={estilos.rotuloInput}>Anilha maior (cm)</Text>
          <TextInput
            value={props.anilha}
            onChangeText={props.setAnilha}
            keyboardType="decimal-pad"
            style={estilos.input}
            accessibilityLabel="Diâmetro da anilha maior em centímetros, para calibrar a escala"
          />
        </View>
      </View>
      <Text style={estilos.textoCinza}>
        A anilha é detectada automaticamente e o centro dela vira o ponto da
        barra. Bumper tem 45 cm de diâmetro.
      </Text>
      {props.erro && <Text style={estilos.erro}>{props.erro}</Text>}

      <View style={estilos.guia}>
        <Text style={estilos.guiaTitulo}>Posicione o celular</Text>
        <Text style={estilos.textoCinza}>{ORIENTACAO_CAMERA[props.movimento]}</Text>
        <Text style={estilos.textoCinza}>
          Altura aproximada do quadril, celular parado. Toque em iniciar, faça o
          levantamento e finalize a tentativa.
        </Text>
      </View>

      <Pressable onPress={props.abrirCamera} style={estilos.botaoPrincipal} accessibilityRole="button">
        <Text style={estilos.botaoPrincipalTexto}>Abrir câmera</Text>
      </Pressable>
      <Text style={estilos.privacidade}>
        Análise no aparelho · nenhum vídeo é gravado ou enviado
      </Text>
    </ScrollView>
  );
}

interface PropsCamera {
  movimento: MovimentoLpo;
  cargaKg: number;
  alturaCm: number;
  diametroAnilhaCm: number;
  voltar: () => void;
  concluir: (analise: AnaliseLpo) => void;
}

function TelaCamera({ movimento, cargaKg, alturaCm, diametroAnilhaCm, voltar, concluir }: PropsCamera) {
  const [permissao, setPermissao] = useState<Permissao>('desconhecida');
  const [pedindo, setPedindo] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [quadrosGravados, setQuadrosGravados] = useState(0);
  const [pessoaTravada, setPessoaTravada] = useState(false);
  const [confianca, setConfianca] = useState<number | null>(null);
  const [anilhaAtual, setAnilhaAtual] = useState<PosePlate | null>(null);
  const [imagemAtual, setImagemAtual] = useState({ width: 0, height: 0 });
  const [cameraFrontal, setCameraFrontal] = useState<CameraFacing>('back');
  const [falha, setFalha] = useState<string | null>(null);
  const [avisoCompatibilidade, setAvisoCompatibilidade] = useState<string | null>(null);
  const [indiceModelo, setIndiceModelo] = useState(0);
  const configuracao = CONFIGURACOES_MODELO[indiceModelo];
  const [modeloPreparado, setModeloPreparado] = useState<{ modelo: PoseModel; caminho: string } | null>(null);
  const caminhoModelo = modeloPreparado?.modelo === configuracao.modelo
    ? modeloPreparado.caminho
    : null;
  const [quadroTravado, setQuadroTravado] = useState<PoseFrame | null>(null);
  // Linha de trajetória do centro da anilha durante a tentativa,
  // como no vídeo de referência: nasce ao iniciar e fica desenhada
  // sobre a câmera até finalizar.
  const [trajetoria, setTrajetoria] = useState<{ x: number; y: number }[]>([]);
  const [tamanhoCamera, setTamanhoCamera] = useState({ width: 0, height: 0 });

  const ancoraRef = useRef<AncoraPessoaLpo | null>(null);
  const quadrosRef = useRef<QuadroLpo[]>([]);
  const gravandoRef = useRef(false);
  const ultimaUiRef = useRef(0);
  const ultimoEsqueletoMsRef = useRef(0);
  const trajetoriaRef = useRef<{ x: number; y: number }[]>([]);

  useEffect(() => {
    let cancelado = false;
    const arquivo = configuracao.modelo === 'lite' ? ARQUIVOS_MODELO.lite : ARQUIVOS_MODELO.full;
    Asset.fromModule(arquivo)
      .downloadAsync()
      .then((asset) => {
        if (cancelado) return;
        if (asset.localUri) {
          setModeloPreparado({ modelo: configuracao.modelo, caminho: asset.localUri });
        } else {
          setFalha('Não consegui preparar o arquivo do modelo de análise neste aparelho.');
        }
      })
      .catch(() => {
        if (!cancelado) {
          setFalha('Não consegui preparar o arquivo do modelo de análise neste aparelho.');
        }
      });
    return () => {
      cancelado = true;
    };
  }, [configuracao.modelo]);

  async function pedirPermissao() {
    if (pedindo) return;
    setPedindo(true);
    setFalha(null);
    try {
      const resultado = await requestCameraPermission();
      if (resultado === 'granted') {
        setPermissao('concedida');
        setRodando(true);
      } else {
        setPermissao('negada');
      }
    } catch {
      setPermissao('negada');
      setFalha('Não consegui abrir o pedido de permissão da câmera.');
    } finally {
      setPedindo(false);
    }
  }

  const aoReceberQuadro = useCallback((quadro: PoseFrame) => {
    const instante = quadro.timestampMs > 0 ? quadro.timestampMs : Date.now();
    const candidatos = (quadro.poses?.length ? quadro.poses : [{ landmarks: quadro.landmarks }])
      .map((pose) => pose.landmarks);
    const selecao = selecionarPessoaLpo(candidatos, ancoraRef.current, instante);
    ancoraRef.current = selecao.ancora;
    setPessoaTravada(Boolean(selecao.pessoa));
    if (selecao.pessoa) {
      ultimoEsqueletoMsRef.current = instante;
      setQuadroTravado({ ...quadro, landmarks: selecao.pessoa });
    } else if (instante - ultimoEsqueletoMsRef.current > 300) {
      // Segura o último esqueleto por ~300 ms: perder a pessoa num
      // quadro só (anilha na frente) não apaga o boneco da tela.
      setQuadroTravado(null);
    }
    // Anilha detectada automaticamente: só entra na gravação quando
    // travada; candidato ainda confirmando fica só no marcador.
    const placa = quadro.plate ?? null;
    setAnilhaAtual(placa);
    setImagemAtual({ width: quadro.imageWidth, height: quadro.imageHeight });
    const anilhaGravada: AnilhaLpo | null = placa?.locked
      ? { x: placa.x, y: placa.y, raio: placa.radius, confianca: placa.confidence }
      : null;
    if (selecao.pessoa) {
      const barra = pontoBarraAoVivo(selecao.pessoa, anilhaGravada);
      setConfianca(barra?.confianca ?? null);
    } else {
      setConfianca(null);
    }
    // Grava também quando a pessoa some atrás da anilha mas ela segue
    // travada: a análise interpola o corpo nas lacunas curtas.
    if (gravandoRef.current && (selecao.pessoa || anilhaGravada)) {
      quadrosRef.current.push({
        t: instante,
        pontos: selecao.pessoa ?? {},
        aspecto: quadro.imageHeight > 0 ? quadro.imageWidth / quadro.imageHeight : undefined,
        anilha: anilhaGravada,
      });
      if (anilhaGravada && anilhaGravada.confianca >= 0.4) {
        const pontos = trajetoriaRef.current;
        const ultimo = pontos[pontos.length - 1];
        if (!ultimo || Math.hypot(anilhaGravada.x - ultimo.x, anilhaGravada.y - ultimo.y) > 0.004) {
          pontos.push({ x: anilhaGravada.x, y: anilhaGravada.y });
          if (pontos.length > 600) {
            trajetoriaRef.current = pontos.filter((_, i) => i % 2 === 0);
          }
          setTrajetoria([...trajetoriaRef.current]);
        }
      }
      const agora = Date.now();
      if (agora - ultimaUiRef.current >= 200) {
        ultimaUiRef.current = agora;
        setQuadrosGravados(quadrosRef.current.length);
      }
    }
  }, []);

  function aoFalhar(erro: PoseFailure) {
    const podeTentar = (erro.reason === 'modelLoad' || erro.reason === 'inferenceRuntime')
      && indiceModelo < CONFIGURACOES_MODELO.length - 1;
    if (podeTentar) {
      const proxima = CONFIGURACOES_MODELO[indiceModelo + 1];
      setIndiceModelo(indiceModelo + 1);
      setFalha(null);
      setAvisoCompatibilidade(
        `Este aparelho não aceitou o modo anterior. Tentando automaticamente: ${proxima.rotulo}.`,
      );
      setRodando(true);
      return;
    }
    setFalha(erro.message
      ? `${MENSAGENS_FALHA[erro.reason]}\nDetalhe técnico: ${erro.message}`
      : MENSAGENS_FALHA[erro.reason]);
    setAvisoCompatibilidade(null);
    if (erro.reason === 'cameraPermission') setPermissao('negada');
    if (['cameraPermission', 'modelLoad', 'inferenceRuntime'].includes(erro.reason)) {
      setRodando(false);
    }
  }

  function iniciarTentativa() {
    quadrosRef.current = [];
    trajetoriaRef.current = [];
    setTrajetoria([]);
    setQuadrosGravados(0);
    gravandoRef.current = true;
    setGravando(true);
  }

  function finalizarTentativa() {
    gravandoRef.current = false;
    setGravando(false);
    setRodando(false);
    concluir(analisarTentativaLpo(quadrosRef.current, {
      movimento, cargaKg, alturaCm, diametroAnilhaCm,
    }));
  }

  function trocarPessoa() {
    ancoraRef.current = null;
    setPessoaTravada(false);
    setQuadroTravado(null);
  }

  return (
    <ScrollView contentContainerStyle={estilos.conteudo}>
      <Cabecalho
        titulo={`${ROTULOS_MOVIMENTO[movimento]} · ${numero(cargaKg)} kg`}
        subtitulo={ORIENTACAO_CAMERA[movimento]}
      />

      <View
        style={estilos.cameraCard}
        onLayout={(evento) => setTamanhoCamera(evento.nativeEvent.layout)}
      >
        {permissao === 'concedida' && caminhoModelo ? (
          <PoseCameraView
            key={`${configuracao.modelo}-${configuracao.delegado}-${cameraFrontal}`}
            style={StyleSheet.absoluteFill}
            isCameraRunning={rodando}
            cameraFacing={cameraFrontal}
            poseModel={configuracao.modelo}
            poseModelPath={caminhoModelo}
            poseDelegate={configuracao.delegado}
            maxPoseCount={4}
            poseFrameRate={30}
            minPoseDetectionConfidence={0.5}
            minPosePresenceConfidence={0.5}
            minTrackingConfidence={0.5}
            skeletonRendering="hidden"
            skeletonColor="#54e6c8"
            onPoseFrame={aoReceberQuadro}
            onPoseFailure={aoFalhar}
          />
        ) : (
          <View style={estilos.cameraVazia}>
            <Text style={estilos.cameraVaziaTitulo}>
              {permissao === 'concedida' ? 'Preparando o modelo…' : 'Câmera de análise'}
            </Text>
            <Text style={estilos.cameraVaziaTexto}>
              {permissao === 'concedida'
                ? 'Copiando o modelo de análise para abrir a câmera.'
                : 'O levantamento é analisado no próprio aparelho. Nenhum vídeo é gravado ou enviado.'}
            </Text>
            {permissao !== 'concedida' && (
              <Pressable
                onPress={() => void pedirPermissao()}
                disabled={pedindo}
                style={estilos.botaoPermissao}
                accessibilityRole="button"
                accessibilityLabel="Permitir câmera para analisar o levantamento"
              >
                <Text style={estilos.botaoPermissaoTexto}>
                  {pedindo ? 'Pedindo permissão…' : 'Permitir câmera'}
                </Text>
              </Pressable>
            )}
            {permissao === 'negada' && (
              <Pressable
                onPress={() => void Linking.openSettings()}
                style={estilos.botaoSecundarioClaro}
                accessibilityRole="button"
                accessibilityLabel="Abrir configurações do aparelho para liberar a câmera"
              >
                <Text style={estilos.botaoSecundarioClaroTexto}>Abrir configurações</Text>
              </Pressable>
            )}
          </View>
        )}

        {quadroTravado && rodando && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <PoseSkeleton
              poseFrame={quadroTravado}
              viewWidth={tamanhoCamera.width}
              viewHeight={tamanhoCamera.height}
              skeletonColor="#54e6c8"
            />
          </View>
        )}

        {trajetoria.length > 1 && rodando && tamanhoCamera.width > 0 && imagemAtual.width > 0 && (
          <LinhaTrajetoria pontos={trajetoria} imagem={imagemAtual} visao={tamanhoCamera} />
        )}

        {anilhaAtual && rodando && tamanhoCamera.width > 0 && imagemAtual.width > 0 && (
          <MarcadorAnilha
            anilha={anilhaAtual}
            imagem={imagemAtual}
            visao={tamanhoCamera}
          />
        )}

        <View pointerEvents="none" style={estilos.selosCamera}>
          <Text style={estilos.selo}>
            {gravando ? `● GRAVANDO TENTATIVA · ${quadrosGravados} quadros` : 'PRONTO'}
          </Text>
          <Text style={estilos.selo}>
            {pessoaTravada ? 'Pessoa travada ✓' : 'Procurando pessoa…'}
          </Text>
          <Text style={estilos.selo}>
            {anilhaAtual?.locked ? 'Anilha travada ✓' : 'Procurando anilha…'}
          </Text>
        </View>
      </View>

      {avisoCompatibilidade && <Text style={estilos.aviso}>{avisoCompatibilidade}</Text>}
      {falha && <Text style={estilos.erro}>{falha}</Text>}
      <Text style={estilos.textoCinza}>
        {configuracao.rotulo}
        {anilhaAtual?.locked
          ? ` · centro da anilha ${numero(anilhaAtual.confidence * 100)}%`
          : ' · procurando a anilha'}
        {!anilhaAtual?.locked && confianca !== null
          ? ` · punhos ${numero(confianca * 100)}% (reserva)`
          : ''}
      </Text>

      {!gravando ? (
        <Pressable
          onPress={iniciarTentativa}
          disabled={permissao !== 'concedida' || !caminhoModelo}
          style={[estilos.botaoPrincipal, (permissao !== 'concedida' || !caminhoModelo) && estilos.botaoDesabilitado]}
          accessibilityRole="button"
          accessibilityLabel="Iniciar tentativa"
        >
          <Text style={estilos.botaoPrincipalTexto}>Iniciar tentativa</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={finalizarTentativa}
          style={[estilos.botaoPrincipal, { backgroundColor: CORES.teal }]}
          accessibilityRole="button"
          accessibilityLabel="Finalizar tentativa e ver o resultado"
        >
          <Text style={estilos.botaoPrincipalTexto}>Finalizar e analisar</Text>
        </Pressable>
      )}

      <View style={estilos.linhaBotoes}>
        <Pressable onPress={trocarPessoa} style={estilos.botaoSecundario} accessibilityRole="button">
          <Text style={estilos.botaoSecundarioTexto}>Trocar pessoa</Text>
        </Pressable>
        <Pressable
          onPress={() => setCameraFrontal(cameraFrontal === 'back' ? 'front' : 'back')}
          style={estilos.botaoSecundario}
          accessibilityRole="button"
        >
          <Text style={estilos.botaoSecundarioTexto}>
            {cameraFrontal === 'back' ? 'Câmera frontal' : 'Câmera traseira'}
          </Text>
        </Pressable>
        <Pressable onPress={voltar} style={estilos.botaoSecundario} accessibilityRole="button">
          <Text style={estilos.botaoSecundarioTexto}>Voltar</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

interface PropsMarcador {
  anilha: PosePlate;
  imagem: { width: number; height: number };
  visao: { width: number; height: number };
}

// Círculo sobre a anilha detectada, com o centro marcado: é esse
// centro que vira o ponto da barra. Mesmo mapeamento cover-fit do
// esqueleto (escala pelo maior lado, imagem centrada e cortada).
// Linha verde da trajetória do centro da anilha, desenhada ao vivo
// sobre a câmera durante a tentativa (pedido a partir do vídeo de
// referência). Mesmo mapeamento cover-fit do marcador.
function LinhaTrajetoria({ pontos, imagem, visao }: {
  pontos: { x: number; y: number }[];
  imagem: { width: number; height: number };
  visao: { width: number; height: number };
}) {
  const escala = Math.max(visao.width / imagem.width, visao.height / imagem.height);
  const desenhadaW = imagem.width * escala;
  const desenhadaH = imagem.height * escala;
  const texto = pontos
    .map((p) => `${p.x * desenhadaW + (visao.width - desenhadaW) / 2},${p.y * desenhadaH + (visao.height - desenhadaH) / 2}`)
    .join(' ');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={visao.width} height={visao.height}>
        <Polyline
          points={texto}
          fill="none"
          stroke="#2ee66b"
          strokeWidth={4}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={0.9}
        />
      </Svg>
    </View>
  );
}

function MarcadorAnilha({ anilha, imagem, visao }: PropsMarcador) {
  const escala = Math.max(visao.width / imagem.width, visao.height / imagem.height);
  const desenhadaW = imagem.width * escala;
  const desenhadaH = imagem.height * escala;
  const cx = anilha.x * desenhadaW + (visao.width - desenhadaW) / 2;
  const cy = anilha.y * desenhadaH + (visao.height - desenhadaH) / 2;
  const raioPx = anilha.radius * imagem.height * escala;
  const cor = anilha.locked ? CORES.laranja : '#f2c14e';
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={visao.width} height={visao.height}>
        <Circle
          cx={cx}
          cy={cy}
          r={raioPx}
          fill="none"
          stroke={cor}
          strokeWidth={3}
          strokeDasharray={anilha.locked ? undefined : '7 6'}
        />
        <Circle cx={cx} cy={cy} r={5} fill={cor} />
        <Line x1={cx - 12} y1={cy} x2={cx + 12} y2={cy} stroke={cor} strokeWidth={2} />
        <Line x1={cx} y1={cy - 12} x2={cx} y2={cy + 12} stroke={cor} strokeWidth={2} />
      </Svg>
    </View>
  );
}

interface PropsResultado {
  analise: AnaliseLpo;
  novaTentativa: () => void;
  trocarMovimento: () => void;
}

function TelaResultado({ analise, novaTentativa, trocarMovimento }: PropsResultado) {
  const detalheFonte = analise.fonteBarra === 'anilha'
    ? 'centro da anilha'
    : analise.fonteBarra === 'mista'
      ? `anilha em ${analise.percentualAnilha}% dos quadros`
      : 'estimativa pelos punhos';
  const metricas = [
    { rotulo: 'Velocidade de pico', valor: `${numero(analise.velocidadePico, 2)} m/s`, detalhe: detalheFonte },
    { rotulo: 'Velocidade média', valor: `${numero(analise.velocidadeMedia, 2)} m/s`, detalhe: 'na puxada' },
    { rotulo: 'Altura máxima da barra', valor: `${numero(analise.alturaMaximaM, 2)} m`, detalhe: detalheFonte },
    { rotulo: 'Afastamento máximo', valor: `${numero(analise.afastamentoMaxCm)} cm`, detalhe: 'em relação à saída' },
    { rotulo: 'Tempo até a extensão', valor: `${numero(analise.tempoAteExtensao, 2)} s`, detalhe: 'da saída à extensão' },
    { rotulo: 'Tempo de entrada', valor: `${numero(analise.tempoEntrada, 2)} s`, detalhe: 'extensão até a recepção' },
  ];
  if (analise.jerk) {
    metricas.push(
      { rotulo: 'Drive do Jerk', valor: `${numero(analise.jerk.velocidadeDrive, 2)} m/s`, detalhe: detalheFonte },
      { rotulo: 'Dip / Split', valor: `${numero(analise.jerk.dipCm)} / ${numero(analise.jerk.splitCm)} cm`, detalhe: 'profundidade / comprimento' },
    );
  }

  return (
    <ScrollView contentContainerStyle={estilos.conteudo}>
      <Cabecalho
        titulo={`Resultado · ${ROTULOS_MOVIMENTO[analise.movimento]}`}
        subtitulo={`${numero(analise.cargaKg)} kg · ${analise.quadros} quadros analisados${analise.fps ? ` · ${numero(analise.fps)} quadros/s` : ''}`}
      />

      <View style={estilos.veredito}>
        <Text style={estilos.vereditoRotulo}>FEEDBACK DO LEVANTAMENTO</Text>
        <Text style={estilos.vereditoTitulo}>{analise.feedback.veredito}</Text>
        <Text style={estilos.vereditoTexto}>{analise.feedback.bem}</Text>
        {analise.feedback.faltou && (
          <Text style={estilos.vereditoTexto}>{analise.feedback.faltou}</Text>
        )}
      </View>

      {analise.trajetoria.length > 1 && (
        <View style={estilos.cartao}>
          <Text style={estilos.cartaoTitulo}>
            {analise.fonteBarra === 'punhos'
              ? 'Trajetória estimada da barra'
              : 'Trajetória do centro da anilha'}
          </Text>
          <GraficoTrajetoria trajetoria={analise.trajetoria} />
          <Text style={estilos.textoCinza}>
            Horizontal: deslocamento em cm a partir da saída. Vertical: altura em cm.
          </Text>
        </View>
      )}

      <View style={estilos.gradeMetricas}>
        {metricas.map((metrica) => (
          <View key={metrica.rotulo} style={estilos.metrica}>
            <Text style={estilos.metricaRotulo}>{metrica.rotulo}</Text>
            <Text style={estilos.metricaValor}>{metrica.valor}</Text>
            <Text style={estilos.textoCinza}>{metrica.detalhe}</Text>
          </View>
        ))}
      </View>

      {analise.fases.length > 0 && (
        <View style={estilos.cartao}>
          <Text style={estilos.cartaoTitulo}>Fases do movimento</Text>
          {analise.fases.map((fase) => (
            <View key={fase.nome} style={estilos.linhaFase}>
              <Text style={estilos.faseNome}>
                {fase.rotulo}
                {fase.tempoSegundos !== null ? ` · ${numero(fase.tempoSegundos, 2)} s` : ''}
              </Text>
              <Text style={estilos.textoCinza}>{fase.detalhe}</Text>
            </View>
          ))}
        </View>
      )}

      {analise.posicao.map((posicao) => (
        <View key={posicao.fase} style={estilos.cartao}>
          <Text style={estilos.cartaoTitulo}>Posição corporal · {posicao.fase}</Text>
          {posicao.itens.map((item) => (
            <View key={item.rotulo} style={estilos.linhaPosicao}>
              <Text style={estilos.texto}>{item.rotulo}</Text>
              <Text style={[
                estilos.posicaoValor,
                item.tom === 'positivo' && { color: CORES.teal },
                item.tom === 'atencao' && { color: CORES.laranja },
              ]}>
                {item.valor}
              </Text>
            </View>
          ))}
        </View>
      ))}

      <View style={[estilos.cartao, estilos.cartaoProxima]}>
        <Text style={estilos.cartaoTitulo}>Próxima tentativa</Text>
        <Text style={estilos.texto}>{analise.feedback.sugestao}</Text>
      </View>

      <View style={estilos.cartao}>
        <Text style={estilos.cartaoTitulo}>Limites desta leitura</Text>
        {analise.avisos.map((aviso) => (
          <Text key={aviso} style={estilos.textoCinza}>• {aviso}</Text>
        ))}
        <Text style={estilos.textoCinza}>
          • Câmera fora do eixo lateral degrada as medidas; confira se o círculo
          ficou sobre a anilha certa durante a tentativa.
        </Text>
      </View>

      <Pressable onPress={novaTentativa} style={estilos.botaoPrincipal} accessibilityRole="button">
        <Text style={estilos.botaoPrincipalTexto}>Nova tentativa</Text>
      </Pressable>
      <Pressable onPress={trocarMovimento} style={estilos.botaoSecundario} accessibilityRole="button">
        <Text style={estilos.botaoSecundarioTexto}>Trocar movimento ou carga</Text>
      </Pressable>
    </ScrollView>
  );
}

function GraficoTrajetoria({ trajetoria }: { trajetoria: { xCm: number; yCm: number }[] }) {
  const largura = 320;
  const alturaGrafico = 220;
  const xs = trajetoria.map((p) => p.xCm);
  const ys = trajetoria.map((p) => p.yCm);
  const minX = Math.min(-15, ...xs);
  const maxX = Math.max(15, ...xs);
  const maxY = Math.max(100, ...ys) * 1.08;
  const px = (x: number) => ((x - minX) / (maxX - minX)) * (largura - 24) + 12;
  const py = (y: number) => alturaGrafico - 14 - (y / maxY) * (alturaGrafico - 28);
  const pontos = trajetoria.map((p) => `${px(p.xCm)},${py(p.yCm)}`).join(' ');
  const primeiro = trajetoria[0];
  const ultimo = trajetoria[trajetoria.length - 1];
  return (
    <Svg width="100%" height={alturaGrafico} viewBox={`0 0 ${largura} ${alturaGrafico}`}>
      <Line x1={px(0)} y1={8} x2={px(0)} y2={alturaGrafico - 14} stroke={CORES.linha} strokeWidth={1.5} strokeDasharray="5 5" />
      <Line x1={12} y1={py(0)} x2={largura - 12} y2={py(0)} stroke={CORES.linha} strokeWidth={1.5} />
      <Polyline points={pontos} fill="none" stroke={CORES.teal} strokeWidth={3.5} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={px(primeiro.xCm)} cy={py(primeiro.yCm)} r={5} fill={CORES.navy} />
      <Circle cx={px(ultimo.xCm)} cy={py(ultimo.yCm)} r={6} fill={CORES.laranja} />
    </Svg>
  );
}

const estilos = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: CORES.papel },
  conteudo: { padding: 16, paddingBottom: 32, gap: 12 },
  cabecalho: {
    backgroundColor: CORES.navy,
    borderRadius: 20,
    padding: 18,
  },
  cabecalhoMarca: { color: '#8fd8ca', fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  cabecalhoTitulo: { color: '#ffffff', fontSize: 26, fontWeight: '900', marginTop: 4 },
  cabecalhoSub: { color: '#c4d5e1', fontSize: 13, marginTop: 4, lineHeight: 18 },
  pergunta: { color: CORES.tinta, fontSize: 21, fontWeight: '800', marginTop: 4 },
  texto: { color: CORES.tinta, fontSize: 14, lineHeight: 20 },
  textoCinza: { color: CORES.cinza, fontSize: 13, lineHeight: 18 },
  cartaoMovimento: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: CORES.cartao,
    borderWidth: 1.5,
    borderColor: CORES.linha,
    borderRadius: 17,
    padding: 13,
  },
  cartaoMovimentoAtivo: { borderColor: CORES.teal },
  anilha: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  anilhaTexto: { color: '#ffffff', fontWeight: '900', fontSize: 13 },
  movimentoNome: { color: CORES.tinta, fontSize: 16, fontWeight: '800' },
  marcaAtiva: { color: CORES.teal, fontSize: 20, fontWeight: '900' },
  linhaInputs: { flexDirection: 'row', gap: 12, marginTop: 4 },
  rotuloInput: { color: CORES.cinza, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  input: {
    backgroundColor: CORES.cartao,
    borderWidth: 1.5,
    borderColor: CORES.linha,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    fontWeight: '700',
    color: CORES.tinta,
  },
  erro: { color: CORES.vermelho, fontSize: 13, lineHeight: 18 },
  aviso: { color: '#8a4b00', fontSize: 13, lineHeight: 18 },
  guia: {
    backgroundColor: '#e7f4f1',
    borderWidth: 1,
    borderColor: '#bfe3da',
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  guiaTitulo: { color: CORES.tinta, fontWeight: '800', fontSize: 14 },
  botaoPrincipal: {
    backgroundColor: CORES.laranja,
    borderRadius: 15,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 4,
  },
  botaoDesabilitado: { opacity: 0.45 },
  botaoPrincipalTexto: { color: '#ffffff', fontSize: 16, fontWeight: '900' },
  privacidade: { color: CORES.cinza, fontSize: 12, textAlign: 'center' },
  cameraCard: {
    height: 460,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#101f2e',
  },
  cameraVazia: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  cameraVaziaTitulo: { color: '#ffffff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  cameraVaziaTexto: { color: '#c4d5e1', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  botaoPermissao: {
    backgroundColor: CORES.laranja,
    borderRadius: 13,
    paddingHorizontal: 20,
    paddingVertical: 13,
    marginTop: 6,
  },
  botaoPermissaoTexto: { color: '#ffffff', fontWeight: '900', fontSize: 15 },
  botaoSecundarioClaro: {
    borderWidth: 1,
    borderColor: '#5b7a94',
    borderRadius: 13,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  botaoSecundarioClaroTexto: { color: '#d5e4ee', fontWeight: '700' },
  selosCamera: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  selo: {
    backgroundColor: 'rgba(5,15,24,0.72)',
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  linhaBotoes: { flexDirection: 'row', gap: 10 },
  botaoSecundario: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: CORES.linha,
    backgroundColor: CORES.cartao,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  botaoSecundarioTexto: { color: CORES.navy2, fontWeight: '800', fontSize: 13 },
  veredito: { backgroundColor: CORES.navy, borderRadius: 18, padding: 16, gap: 6 },
  vereditoRotulo: { color: '#8fd8ca', fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  vereditoTitulo: { color: '#ffffff', fontSize: 21, fontWeight: '900' },
  vereditoTexto: { color: '#d5e4ee', fontSize: 14, lineHeight: 20 },
  cartao: {
    backgroundColor: CORES.cartao,
    borderWidth: 1,
    borderColor: CORES.linha,
    borderRadius: 17,
    padding: 15,
    gap: 8,
  },
  cartaoProxima: { borderColor: CORES.teal, backgroundColor: '#e7f4f1' },
  cartaoTitulo: { color: CORES.tinta, fontSize: 15, fontWeight: '900' },
  gradeMetricas: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metrica: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: CORES.cartao,
    borderWidth: 1,
    borderColor: CORES.linha,
    borderRadius: 15,
    padding: 12,
    gap: 2,
  },
  metricaRotulo: {
    color: CORES.cinza,
    fontSize: 10.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  metricaValor: { color: CORES.tinta, fontSize: 19, fontWeight: '900' },
  linhaFase: { borderTopWidth: 1, borderTopColor: CORES.linha, paddingTop: 8, gap: 2 },
  faseNome: { color: CORES.tinta, fontWeight: '800', fontSize: 14 },
  linhaPosicao: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: CORES.linha,
    paddingTop: 8,
  },
  posicaoValor: { color: CORES.tinta, fontWeight: '900', fontSize: 14 },
});

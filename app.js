(function () {
  'use strict';

  var STORAGE_KEY = 'blackdog-demo-state-v1';
  var DATA_DEMO = '22/12/2026';
  var DATA_EXTENSO = 'terça-feira, 22 de dezembro de 2026';
  var DATA_CURTA = '22/12';
  var ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var CARTAO_FIXO = { codigo: 'BD-0001', nome: 'Cliente Demo' };
  var NFC_NOTA = 'NFC: fase futura, depende de aprovação da Apple e leitor certificado.';
  var METODOS = {
    pix_simulado: 'Pix (simulado)',
    credito_simulado: 'Cartão de crédito (simulado)',
    dinheiro_simulado: 'Dinheiro (simulado)',
    cartao_simulado: 'Cartão (simulado)'
  };
  var CANAIS = { totem: 'Totem', caixa: 'Caixa' };
  var METODOS_POR_CANAL = {
    totem: ['pix_simulado', 'credito_simulado'],
    caixa: ['dinheiro_simulado', 'cartao_simulado', 'pix_simulado']
  };

  var formatadorMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  var menuData = null;
  var estado = carregarEstado();
  var visaoCelular = 'card';
  var abaAtiva = 'atendente';
  var atendenteEtapa = 'inicio';
  var totemLeitura = false;
  var caixaLeitura = false;
  var linhaCancelandoId = null;
  var toastTimer = null;
  var bannerTimer = null;
  var bannerAnimId = null;
  var qrAmpliadoAberto = false;
  var simCenaAtual = 0;
  var simTocando = false;
  var simTimer = null;
  var prefereMenosMovimento = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function $(seletor, raiz) { return (raiz || document).querySelector(seletor); }

  function elem(tag, classe, texto) {
    var no = document.createElement(tag);
    if (classe) no.className = classe;
    if (texto !== undefined && texto !== null) no.textContent = String(texto);
    return no;
  }

  function botao(texto, classe) {
    var b = elem('button', classe, texto);
    b.type = 'button';
    return b;
  }

  function reais(centavos) {
    return formatadorMoeda.format((Number(centavos) || 0) / 100).replace(/\u00a0/g, ' ');
  }

  function pad3(numero) {
    return String(numero).padStart(3, '0');
  }

  function normalizar(texto) {
    return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function horaAtual() {
    return new Date().toLocaleTimeString('pt-BR', { hour12: false, hour: '2-digit', minute: '2-digit' });
  }

  function horaComSegundos() {
    return new Date().toLocaleTimeString('pt-BR', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  // ---------------------------------------------------------------------
  // Estado (memória + localStorage) — versão 2: cartão fixo + comandas por noite
  // ---------------------------------------------------------------------
  function estadoInicial() {
    return {
      versao: 2,
      cartao: {
        codigo: CARTAO_FIXO.codigo,
        nome: CARTAO_FIXO.nome,
        criadoEm: DATA_DEMO,
        origem: 'QR da entrada'
      },
      proximoNumero: 2,
      ativaId: 'n001',
      comandas: [{
        id: 'n001',
        numero: 1,
        data: DATA_DEMO,
        abertaEm: '18:40',
        cliente: CARTAO_FIXO.nome,
        status: 'aberta',
        itens: [
          { linhaId: 'l-001-1', itemId: 'bd-pulled-pork', nome: 'BD Pulled Pork', precoCentavos: 3600, quantidade: 1, cancelado: false, motivoCancelamento: null, canceladoEm: null },
          { linhaId: 'l-001-2', itemId: 'bd-burguer', nome: 'BD Burguer', precoCentavos: 4100, quantidade: 1, cancelado: false, motivoCancelamento: null, canceladoEm: null },
          { linhaId: 'l-001-3', itemId: 'suco-amazonique', nome: 'Suco Amazonique', precoCentavos: 1000, quantidade: 1, cancelado: false, motivoCancelamento: null, canceladoEm: null }
        ],
        pagamento: null
      }]
    };
  }

  function estadoValido(obj) {
    if (!obj || typeof obj !== 'object' || obj.versao !== 2) return false;
    if (!obj.cartao || typeof obj.cartao !== 'object') return false;
    if (typeof obj.cartao.codigo !== 'string' || !/^BD-\d{4}$/.test(obj.cartao.codigo)) return false;
    if (typeof obj.cartao.nome !== 'string' || !obj.cartao.nome.trim()) return false;
    if (!Array.isArray(obj.comandas) || !obj.comandas.length) return false;
    if (!Number.isInteger(obj.proximoNumero) || obj.proximoNumero < 1) return false;
    if (!obj.comandas.some(function (c) { return c && c.id === obj.ativaId; })) return false;
    var abertas = 0;
    for (var i = 0; i < obj.comandas.length; i++) {
      var c = obj.comandas[i];
      if (!c || typeof c.id !== 'string' || !Number.isInteger(c.numero) || typeof c.cliente !== 'string') return false;
      if (c.status !== 'aberta' && c.status !== 'paga') return false;
      if (!Array.isArray(c.itens)) return false;
      for (var j = 0; j < c.itens.length; j++) {
        var it = c.itens[j];
        if (!it || typeof it.linhaId !== 'string' || typeof it.nome !== 'string' || !Number.isInteger(it.precoCentavos) || !Number.isInteger(it.quantidade)) return false;
      }
      if (c.status === 'aberta') {
        abertas += 1;
      } else {
        var p = c.pagamento;
        if (!p || typeof p.verificacao !== 'string' || typeof p.metodoLabel !== 'string') return false;
        if (p.canal !== 'totem' && p.canal !== 'caixa') return false;
      }
    }
    if (abertas > 1) return false;
    return true;
  }

  function carregarEstado() {
    try {
      var bruto = window.localStorage.getItem(STORAGE_KEY);
      if (bruto) {
        var obj = JSON.parse(bruto);
        if (estadoValido(obj)) return obj;
      }
    } catch (erro) { /* estado antigo ou inválido: ignora e usa o inicial */ }
    return estadoInicial();
  }

  function salvarEstado() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(estado)); } catch (erro) { /* memória apenas */ }
  }

  function comandaAtiva() {
    return estado.comandas.find(function (c) { return c.id === estado.ativaId; }) || estado.comandas[estado.comandas.length - 1];
  }

  function comandaEmAberto() {
    var c = comandaAtiva();
    return !!(estado.cartao && c && c.status === 'aberta');
  }

  function ultimaComandaPaga() {
    for (var i = estado.comandas.length - 1; i >= 0; i--) {
      if (estado.comandas[i] && estado.comandas[i].status === 'paga') return estado.comandas[i];
    }
    return null;
  }

  function podeLancar() {
    return !!(estado.cartao && comandaEmAberto() && atendenteEtapa === 'confirmado');
  }

  function totalComanda(comanda) {
    if (!comanda) return 0;
    return comanda.itens.reduce(function (soma, item) {
      if (item.cancelado) return soma;
      return soma + (item.precoCentavos * item.quantidade);
    }, 0);
  }

  function unidadesAtivas(comanda) {
    if (!comanda) return 0;
    return comanda.itens.reduce(function (soma, item) {
      if (item.cancelado) return soma;
      return soma + item.quantidade;
    }, 0);
  }

  function gerarIdLinha() {
    return 'l-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function gerarVerificacao() {
    var existentes = {};
    estado.comandas.forEach(function (c) {
      if (c.pagamento && c.pagamento.verificacao) existentes[c.pagamento.verificacao] = true;
    });
    for (var tentativa = 0; tentativa < 60; tentativa++) {
      var numeros = new Uint32Array(6);
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        window.crypto.getRandomValues(numeros);
      } else {
        for (var n = 0; n < numeros.length; n++) numeros[n] = Math.floor(Math.random() * 1000000000);
      }
      var sufixo = '';
      for (var i = 0; i < 6; i++) sufixo += ALFABETO[numeros[i] % ALFABETO.length];
      var codigo = 'BDV-' + sufixo;
      if (!existentes[codigo]) return codigo;
    }
    return 'BDV-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  // ---------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------
  function mostrarToast(mensagem) {
    var alvo = $('#toast');
    if (!alvo) return;
    alvo.textContent = mensagem;
    alvo.classList.add('show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { alvo.classList.remove('show'); }, 2800);
  }

  // ---------------------------------------------------------------------
  // Banner de notificação no iPhone + animação do total
  // ---------------------------------------------------------------------
  function animarTotalBanner(de, para) {
    var alvo = $('#phoneBanner [data-banner="total"]');
    if (!alvo) return;
    if (bannerAnimId) {
      window.cancelAnimationFrame(bannerAnimId);
      bannerAnimId = null;
    }
    if (prefereMenosMovimento) {
      alvo.textContent = reais(para);
      return;
    }
    var duracao = 540;
    var inicio = null;
    function passo(ts) {
      if (!inicio) inicio = ts;
      var p = Math.min(1, (ts - inicio) / duracao);
      var eased = 1 - Math.pow(1 - p, 3);
      alvo.textContent = reais(Math.round(de + (para - de) * eased));
      if (p < 1) {
        bannerAnimId = window.requestAnimationFrame(passo);
      } else {
        alvo.textContent = reais(para);
        bannerAnimId = null;
      }
    }
    bannerAnimId = window.requestAnimationFrame(passo);
  }

  function esconderBannerCelular() {
    var banner = $('#phoneBanner');
    if (bannerTimer) { window.clearTimeout(bannerTimer); bannerTimer = null; }
    if (bannerAnimId) { window.cancelAnimationFrame(bannerAnimId); bannerAnimId = null; }
    if (!banner) return;
    banner.hidden = true;
    banner.classList.remove('banner-anim');
  }

  function mostrarBannerCelular(titulo, texto, rotuloTotal, totalDe, totalPara) {
    var banner = $('#phoneBanner');
    if (!banner) return;
    $('[data-banner="titulo"]', banner).textContent = titulo;
    $('[data-banner="texto"]', banner).textContent = texto;
    $('[data-banner="rotulo"]', banner).textContent = rotuloTotal;
    var totalEl = $('[data-banner="total"]', banner);
    if (prefereMenosMovimento) totalEl.textContent = reais(totalPara);
    banner.hidden = false;
    banner.classList.remove('banner-anim');
    void banner.offsetWidth;
    if (!prefereMenosMovimento) banner.classList.add('banner-anim');
    animarTotalBanner(totalDe, totalPara);
    if (bannerTimer) window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(function () {
      banner.hidden = true;
      banner.classList.remove('banner-anim');
      bannerTimer = null;
    }, 3600);
  }

  // ---------------------------------------------------------------------
  // Cardápio (menu.json local) + filtros
  // ---------------------------------------------------------------------
  async function carregarMenu() {
    try {
      var resposta = await fetch('menu.json', { cache: 'no-store' });
      if (!resposta.ok) throw new Error('HTTP ' + resposta.status);
      var dados = await resposta.json();
      if (!dados || !Array.isArray(dados.categorias)) throw new Error('Formato inválido');
      menuData = dados;
      preencherFiltroCategorias();
      renderMenu(false);
    } catch (erro) {
      menuData = null;
      var lista = $('#listaCardapio');
      if (lista) {
        lista.replaceChildren(elem('p', 'empty-state', 'Não foi possível carregar o cardápio (menu.json). Sirva a pasta demo por HTTP (ex.: python3 -m http.server) para ver a demonstração completa.'));
      }
      var resumo = $('#menuResumo');
      if (resumo) resumo.textContent = 'Cardápio indisponível';
      var filtro = $('#filtroCategoria');
      if (filtro) {
        filtro.replaceChildren(elem('option', null, 'Todas as categorias'));
        filtro.disabled = true;
      }
      var busca = $('#buscaMenu');
      if (busca) busca.disabled = true;
    }
  }

  function preencherFiltroCategorias() {
    var select = $('#filtroCategoria');
    if (!select || !menuData) return;
    var anterior = select.value || '';
    var opcoes = [elem('option', null, 'Todas as categorias')];
    opcoes[0].value = '';
    menuData.categorias.forEach(function (cat) {
      var op = elem('option', null, cat.nome);
      op.value = cat.id;
      opcoes.push(op);
    });
    select.replaceChildren.apply(select, opcoes);
    select.value = opcoes.some(function (o) { return o.value === anterior; }) ? anterior : '';
  }

  function renderMenu(manterScroll) {
    if (!menuData) return;
    var lista = $('#listaCardapio');
    var resumo = $('#menuResumo');
    var filtroSelect = $('#filtroCategoria');
    var buscaInput = $('#buscaMenu');
    if (!lista) return;
    var scrollAnterior = lista.scrollTop;
    var filtroId = filtroSelect ? filtroSelect.value : '';
    var busca = normalizar(buscaInput ? buscaInput.value : '');
    var mostrados = 0;
    var semPrecoVisiveis = 0;
    var mostrouBloco = false;
    var ativa = comandaAtiva();
    var liberado = podeLancar();
    var motivoBloqueio = !estado.cartao
      ? 'Crie o cartão lendo o QR da entrada na aba Atendente.'
      : (!ativa || ativa.status !== 'aberta'
        ? 'Comanda paga — use Próxima visita para abrir uma nova comanda no mesmo cartão.'
        : (atendenteEtapa !== 'confirmado' ? 'Leia o QR do cartão e confirme o cliente na aba Atendente antes de lançar itens.' : ''));
    var fragmento = document.createDocumentFragment();

    menuData.categorias.forEach(function (cat) {
      if (filtroId && cat.id !== filtroId) return;
      var itens = (cat.itens || []).filter(function (item) {
        if (!busca) return true;
        var texto = normalizar([item.nome, item.subtitulo, item.descricao, cat.nome].join(' '));
        return texto.indexOf(busca) !== -1;
      });
      if (!itens.length) {
        if (filtroId === cat.id && !busca) {
          mostrouBloco = true;
          var grupoVazio = elem('div', 'menu-grupo');
          var tituloVazio = elem('h3', 'menu-grupo-titulo', cat.nome);
          tituloVazio.append(elem('span', null, '0 itens'));
          grupoVazio.append(tituloVazio);
          grupoVazio.append(elem('p', 'empty-state', (cat.observacao ? cat.observacao + '. ' : '') + 'Nenhum item cadastrado nesta categoria na demonstração.'));
          fragmento.append(grupoVazio);
        }
        return;
      }
      mostrouBloco = true;
      var grupo = elem('div', 'menu-grupo');
      var titulo = elem('h3', 'menu-grupo-titulo', cat.nome);
      titulo.append(elem('span', null, itens.length + (itens.length === 1 ? ' item' : ' itens')));
      grupo.append(titulo);

      itens.forEach(function (item) {
        mostrados += 1;
        var disponivel = item.ativo !== false && item.preco_centavos !== null && item.preco_centavos !== undefined;
        if (item.preco_centavos === null || item.preco_centavos === undefined) semPrecoVisiveis += 1;
        var linha = elem('div', 'menu-row');
        var info = elem('div', 'menu-row-info');
        info.append(elem('span', 'menu-row-nome', item.nome));
        if (item.descricao) info.append(elem('span', 'menu-row-desc', item.descricao));
        var direita = elem('div', 'menu-row-right');
        var preco = elem('span', 'menu-row-preco' + (disponivel ? '' : ' sem-preco'), disponivel ? reais(item.preco_centavos) : 'Sem preço');
        var btn = botao('+ Lançar', 'btn-add');
        btn.dataset.itemId = item.id;
        if (!disponivel) {
          btn.disabled = true;
          btn.textContent = item.ativo === false ? 'Indisponível' : 'Sem preço';
          btn.title = item.ativo === false ? 'Item desativado' : 'Item sem preço no cardápio — indisponível na demonstração';
        } else if (!liberado) {
          btn.disabled = true;
          btn.title = motivoBloqueio;
        } else {
          btn.addEventListener('click', function () { adicionarItem(item); });
        }
        direita.append(preco, btn);
        linha.append(info, direita);
        grupo.append(linha);
      });
      fragmento.append(grupo);
    });

    lista.replaceChildren(fragmento);
    if (!mostrouBloco) {
      lista.append(elem('p', 'empty-state', 'Nenhum item encontrado com essa busca. Tente outro nome ou categoria.'));
    }
    lista.scrollTop = manterScroll ? scrollAnterior : 0;
    if (resumo) {
      var texto = mostrados + (mostrados === 1 ? ' item' : ' itens');
      if (semPrecoVisiveis) texto += ' · ' + semPrecoVisiveis + ' sem preço';
      resumo.textContent = texto;
    }
  }

  // ---------------------------------------------------------------------
  // Ações do atendente / pagamento / próxima visita
  // ---------------------------------------------------------------------
  function adicionarItem(item) {
    if (!estado.cartao) {
      mostrarToast('Crie o cartão lendo o QR da entrada na aba Atendente.');
      return;
    }
    var comanda = comandaAtiva();
    if (!comanda) return;
    if (comanda.status !== 'aberta') {
      mostrarToast('Comanda paga não aceita novos itens. Use Próxima visita para abrir outra comanda no mesmo cartão.');
      return;
    }
    if (atendenteEtapa !== 'confirmado') {
      mostrarToast('Leia o QR do cartão e confirme o cliente na aba Atendente antes de lançar.');
      return;
    }
    if (!item || item.ativo === false || item.preco_centavos === null || item.preco_centavos === undefined) return;
    var totalAntes = totalComanda(comanda);
    var preco = Number(item.preco_centavos);
    var existente = comanda.itens.find(function (linha) {
      return !linha.cancelado && linha.itemId === item.id && linha.precoCentavos === preco;
    });
    if (existente) {
      existente.quantidade += 1;
    } else {
      comanda.itens.push({
        linhaId: gerarIdLinha(),
        itemId: item.id,
        nome: item.nome,
        precoCentavos: preco,
        quantidade: 1,
        cancelado: false,
        motivoCancelamento: null,
        canceladoEm: null
      });
    }
    salvarEstado();
    renderTudo();
    mostrarToast('Garçom lançou ' + item.nome + ' na comanda ' + pad3(comanda.numero));
    mostrarBannerCelular(
      'Comanda ' + pad3(comanda.numero) + ' atualizada',
      'Garçom lançou: ' + item.nome,
      'Novo total',
      totalAntes,
      totalComanda(comanda)
    );
  }

  function abrirCancelar(linhaId) {
    var comanda = comandaAtiva();
    if (!comanda || comanda.status !== 'aberta') return;
    if (atendenteEtapa !== 'confirmado') {
      mostrarToast('Leia o QR do cartão e confirme o cliente antes de cancelar itens.');
      return;
    }
    var item = comanda.itens.find(function (l) { return l.linhaId === linhaId && !l.cancelado; });
    if (!item) return;
    linhaCancelandoId = linhaId;
    var nome = $('#cancelarItemNome');
    if (nome) nome.textContent = item.quantidade + '× ' + item.nome + ' — ' + reais(item.precoCentavos * item.quantidade);
    var campo = $('#motivoCancelamento');
    if (campo) campo.value = '';
    esconderErroCancelar();
    var modal = $('#modalCancelar');
    if (modal) {
      if (typeof modal.showModal === 'function') { if (!modal.open) modal.showModal(); }
      else modal.setAttribute('open', 'open');
    }
    window.setTimeout(function () { if (campo) campo.focus(); }, 40);
  }

  function fecharCancelar() {
    var modal = $('#modalCancelar');
    if (modal) {
      if (modal.open) modal.close();
      else modal.removeAttribute('open');
    }
    linhaCancelandoId = null;
  }

  function mostrarErroCancelar(mensagem) {
    var alvo = $('#erroCancelamento');
    if (!alvo) return;
    alvo.textContent = mensagem;
    alvo.hidden = false;
  }

  function esconderErroCancelar() {
    var alvo = $('#erroCancelamento');
    if (!alvo) return;
    alvo.textContent = '';
    alvo.hidden = true;
  }

  function confirmarCancelamento(evento) {
    evento.preventDefault();
    var comanda = comandaAtiva();
    if (!comanda || !linhaCancelandoId) return;
    var campo = $('#motivoCancelamento');
    var motivo = campo ? campo.value.trim() : '';
    if (motivo.length < 2) {
      mostrarErroCancelar('Informe o motivo do cancelamento (mínimo 2 caracteres).');
      if (campo) campo.focus();
      return;
    }
    var item = comanda.itens.find(function (l) { return l.linhaId === linhaCancelandoId && !l.cancelado; });
    if (!item) { fecharCancelar(); return; }
    var totalAntes = totalComanda(comanda);
    item.cancelado = true;
    item.motivoCancelamento = motivo;
    item.canceladoEm = horaAtual();
    salvarEstado();
    fecharCancelar();
    renderTudo();
    mostrarToast('Item cancelado: ' + item.nome);
    mostrarBannerCelular(
      'Item cancelado',
      item.nome + ' saiu do total',
      'Novo total',
      totalAntes,
      totalComanda(comanda)
    );
  }

  function pagarComanda(metodo, canal) {
    if (!estado.cartao) {
      mostrarToast('Crie o cartão lendo o QR da entrada na aba Atendente.');
      return;
    }
    var comanda = comandaAtiva();
    if (!comanda) return;
    if (comanda.status === 'paga') {
      mostrarToast('Comanda já paga — não é possível pagar duas vezes.');
      return;
    }
    if (!METODOS[metodo] || !CANAIS[canal]) return;
    if (METODOS_POR_CANAL[canal].indexOf(metodo) === -1) return;
    var total = totalComanda(comanda);
    if (total <= 0) {
      mostrarToast('Comanda zerada não pode ser paga. O garçom precisa lançar o consumo.');
      return;
    }
    comanda.status = 'paga';
    comanda.pagamento = {
      metodo: metodo,
      metodoLabel: METODOS[metodo],
      canal: canal,
      canalLabel: CANAIS[canal],
      verificacao: gerarVerificacao(),
      data: DATA_DEMO,
      hora: horaAtual(),
      simulado: true
    };
    visaoCelular = 'card';
    atendenteEtapa = 'inicio';
    totemLeitura = canal === 'totem';
    caixaLeitura = canal === 'caixa';
    fecharQrAmpliado();
    salvarEstado();
    renderTudo();
    if (abaAtiva === 'totem' || abaAtiva === 'caixa') renderOperacaoAtiva();
    mostrarToast('Pagamento simulado aprovado no ' + CANAIS[canal] + ': ' + METODOS[metodo] + ' • ' + reais(total));
    mostrarBannerCelular(
      'Pagamento simulado aprovado',
      METODOS[metodo] + ' no ' + CANAIS[canal] + ' • baixa automática',
      'Total pago',
      0,
      total
    );
  }

  function criarCartaoEntrada() {
    estado = {
      versao: 2,
      cartao: {
        codigo: CARTAO_FIXO.codigo,
        nome: CARTAO_FIXO.nome,
        criadoEm: DATA_DEMO,
        origem: 'QR da entrada'
      },
      proximoNumero: 2,
      ativaId: 'n001',
      comandas: [{
        id: 'n001',
        numero: 1,
        data: DATA_DEMO,
        abertaEm: horaAtual(),
        cliente: CARTAO_FIXO.nome,
        status: 'aberta',
        itens: [],
        pagamento: null
      }]
    };
    visaoCelular = 'card';
    atendenteEtapa = 'inicio';
    totemLeitura = false;
    caixaLeitura = false;
    abaAtiva = 'atendente';
    fecharQrAmpliado();
    esconderBannerCelular();
    salvarEstado();
    renderTudo();
    mostrarAba('atendente');
    mostrarToast('QR da entrada lido (simulado): cartão fixo BD-0001 criado com a comanda 001 aberta');
  }

  function proximaVisita() {
    if (!estado.cartao) {
      mostrarToast('Crie o cartão lendo o QR da entrada na aba Atendente.');
      return;
    }
    var ativa = comandaAtiva();
    if (ativa && ativa.status === 'aberta') {
      mostrarToast('Já existe uma comanda aberta neste cartão. Faça a baixa antes da próxima visita.');
      return;
    }
    var numero = estado.proximoNumero;
    var id = 'n' + pad3(numero);
    while (estado.comandas.some(function (c) { return c.id === id; })) {
      numero += 1;
      id = 'n' + pad3(numero);
    }
    estado.comandas.push({
      id: id,
      numero: numero,
      data: DATA_DEMO,
      abertaEm: horaAtual(),
      cliente: estado.cartao.nome,
      status: 'aberta',
      itens: [],
      pagamento: null
    });
    estado.ativaId = id;
    estado.proximoNumero = numero + 1;
    visaoCelular = 'card';
    atendenteEtapa = 'inicio';
    totemLeitura = false;
    caixaLeitura = false;
    fecharQrAmpliado();
    esconderBannerCelular();
    salvarEstado();
    renderTudo();
    mostrarToast('Próxima visita: comanda ' + pad3(numero) + ' aberta no mesmo cartão ' + estado.cartao.codigo);
    mostrarBannerCelular(
      'Nova comanda ' + pad3(numero) + ' aberta',
      'Mesmo cartão ' + estado.cartao.codigo + ' • pronto para a próxima visita',
      'Consumo de hoje',
      0,
      0
    );
  }

  function verComprovante() {
    if (!ultimaComandaPaga()) return;
    fecharQrAmpliado();
    visaoCelular = visaoCelular === 'receipt' ? 'card' : 'receipt';
    renderPhone();
    renderPhoneBotoes();
  }

  function reiniciarDemo() {
    estado = estadoInicial();
    visaoCelular = 'card';
    abaAtiva = 'atendente';
    atendenteEtapa = 'inicio';
    totemLeitura = false;
    caixaLeitura = false;
    linhaCancelandoId = null;
    fecharQrAmpliado();
    esconderBannerCelular();
    fecharCancelar();
    fecharFechamento();
    var busca = $('#buscaMenu');
    if (busca) busca.value = '';
    var filtro = $('#filtroCategoria');
    if (filtro) filtro.value = '';
    salvarEstado();
    preencherFiltroCategorias();
    renderTudo();
    mostrarAba('atendente');
    var listaCardapio = $('#listaCardapio');
    if (listaCardapio) listaCardapio.scrollTop = 0;
    var listaItens = $('#listaItensComanda');
    if (listaItens) listaItens.scrollTop = 0;
    mostrarToast('Demonstração reiniciada — cartão BD-0001 com a comanda 001 em aberto (R$ 87,00)');
  }

  // ---------------------------------------------------------------------
  // iPhone: cartão fixo Apple Wallet + comprovante (sem botões no aparelho)
  // ---------------------------------------------------------------------
  function desenharQrIlustrativo(canvas, texto) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var totalModulos = 29;
    var quiet = 4;
    var grade = 21;
    var tamanho = canvas.width;
    var celula = tamanho / totalModulos;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tamanho, tamanho);
    ctx.fillStyle = '#0F0D0B';

    function emFinder(x, y) {
      return (x < 7 && y < 7) || (x >= 14 && y < 7) || (x < 7 && y >= 14);
    }
    function bitFinder(x, y) {
      var lx = x >= 14 ? x - 14 : x;
      var ly = y >= 14 ? y - 14 : y;
      return lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4);
    }
    function bit(x, y) {
      if (emFinder(x, y)) return bitFinder(x, y);
      if (x === 6 || y === 6) return (x + y) % 2 === 0;
      var h = 2166136261 ^ Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
      for (var i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
      h ^= h >>> 13;
      h = Math.imul(h, 1274126177);
      h ^= h >>> 16;
      return (h & 1) === 1;
    }
    for (var y = 0; y < grade; y++) {
      for (var x = 0; x < grade; x++) {
        if (!bit(x, y)) continue;
        ctx.fillRect((x + quiet) * celula, (y + quiet) * celula, celula + 0.25, celula + 0.25);
      }
    }
  }

  // ---------------------------------------------------------------------
  // QR code real, gerado localmente (QR versão 1-M, modo byte) para o cartão.
  // Codifica somente o código do cartão (ex.: "BD-0001"), sem URL nem dados extras.
  // ---------------------------------------------------------------------
  var QR_GF_EXP = new Array(512);
  var QR_GF_LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      QR_GF_EXP[i] = x;
      QR_GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (var j = 255; j < 512; j++) QR_GF_EXP[j] = QR_GF_EXP[j - 255];
  })();

  function qrGfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
  }

  function qrPolyMul(a, b) {
    var out = new Array(a.length + b.length - 1).fill(0);
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) out[i + j] ^= qrGfMul(a[i], b[j]);
    }
    return out;
  }

  function qrReedSolomon(data, ecCount) {
    var gen = [1];
    for (var i = 0; i < ecCount; i++) gen = qrPolyMul(gen, [1, QR_GF_EXP[i]]);
    var rem = new Array(ecCount).fill(0);
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ rem[0];
      rem.shift();
      rem.push(0);
      for (var j = 0; j < ecCount; j++) rem[j] ^= qrGfMul(gen[j + 1], factor);
    }
    return rem;
  }

  function qrEncodeBytes(texto) {
    var bytes = [];
    for (var i = 0; i < texto.length; i++) {
      var code = texto.charCodeAt(i);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) { bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F)); }
      else { bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F)); }
    }
    return bytes;
  }

  function gerarMatrizQr(texto) {
    var bytes = qrEncodeBytes(texto);
    if (bytes.length > 14) throw new Error('QR: texto longo para a versão 1-M');
    var dataCodewords = 16;
    var ecCodewords = 10;
    var size = 21;
    var bits = [];
    function pushBits(valor, qtd) {
      for (var b = qtd - 1; b >= 0; b--) bits.push((valor >> b) & 1);
    }
    pushBits(0x4, 4);
    pushBits(bytes.length, 8);
    bytes.forEach(function (b) { pushBits(b, 8); });
    var capacityBits = dataCodewords * 8;
    for (var t = 0; t < 4 && bits.length < capacityBits; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var codewords = [];
    for (var i = 0; i < bits.length; i += 8) {
      var val = 0;
      for (var k = 0; k < 8; k++) val = (val << 1) | bits[i + k];
      codewords.push(val);
    }
    var pads = [0xEC, 0x11];
    var pi = 0;
    while (codewords.length < dataCodewords) codewords.push(pads[pi++ % 2]);
    var ec = qrReedSolomon(codewords, ecCodewords);
    var all = codewords.concat(ec);

    var mat = [];
    var func = [];
    for (var r = 0; r < size; r++) {
      mat.push(new Array(size).fill(false));
      func.push(new Array(size).fill(false));
    }
    function setFunc(x, y, dark) {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      mat[y][x] = dark;
      func[y][x] = true;
    }
    [[0, 0], [size - 7, 0], [0, size - 7]].forEach(function (pos) {
      var x0 = pos[0], y0 = pos[1];
      for (var dy = -1; dy <= 7; dy++) {
        for (var dx = -1; dx <= 7; dx++) {
          var x = x0 + dx, y = y0 + dy;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          var dentro = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
          var dark = false;
          if (dentro) {
            var borda = dx === 0 || dx === 6 || dy === 0 || dy === 6;
            var centro = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
            dark = borda || centro;
          }
          setFunc(x, y, dark);
        }
      }
    });
    for (var ti = 8; ti <= size - 9; ti++) {
      setFunc(ti, 6, ti % 2 === 0);
      setFunc(6, ti, ti % 2 === 0);
    }
    for (var fq = 0; fq <= 8; fq++) {
      if (fq !== 6) { func[8][fq] = true; func[fq][8] = true; }
    }
    for (var fq2 = size - 8; fq2 < size; fq2++) {
      func[8][fq2] = true;
      func[fq2][8] = true;
    }
    func[size - 8][8] = true;
    mat[size - 8][8] = true;

    var mask = 0;
    var bitIdx = 0;
    var totalBits = all.length * 8;
    var upward = true;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        var y = upward ? size - 1 - vert : vert;
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          if (func[y][x]) continue;
          var bit = 0;
          if (bitIdx < totalBits) bit = (all[Math.floor(bitIdx / 8)] >> (7 - (bitIdx % 8))) & 1;
          bitIdx += 1;
          var darkData = bit === 1;
          if (((y + x) % 2) === 0) darkData = !darkData;
          mat[y][x] = darkData;
          func[y][x] = true;
        }
      }
      upward = !upward;
    }

    var ecLevelBits = 0; // nível M
    var dataFmt = (ecLevelBits << 3) | mask;
    var remFmt = dataFmt;
    for (var ff = 0; ff < 10; ff++) remFmt = (remFmt << 1) ^ ((remFmt >>> 9) * 0x537);
    var fmt = ((dataFmt << 10) | remFmt) ^ 0x5412;
    function fmtBit(idx) { return ((fmt >>> idx) & 1) !== 0; }
    for (var fa = 0; fa <= 5; fa++) setFunc(8, fa, fmtBit(fa));
    setFunc(8, 7, fmtBit(6));
    setFunc(8, 8, fmtBit(7));
    setFunc(7, 8, fmtBit(8));
    for (var fb = 9; fb < 15; fb++) setFunc(14 - fb, 8, fmtBit(fb));
    for (var fc = 0; fc < 8; fc++) setFunc(size - 1 - fc, 8, fmtBit(fc));
    for (var fd = 0; fd < 7; fd++) setFunc(8, size - 7 + fd, fmtBit(8 + fd));
    setFunc(8, size - 8, true);
    return mat;
  }

  function desenharQrReal(canvas, texto) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    var matriz;
    try { matriz = gerarMatrizQr(texto); } catch (erro) { return; }
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var quiet = 4;
    var modulos = matriz.length + quiet * 2;
    var celula = canvas.width / modulos;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0F0D0B';
    for (var y = 0; y < matriz.length; y++) {
      for (var x = 0; x < matriz.length; x++) {
        if (!matriz[y][x]) continue;
        ctx.fillRect((x + quiet) * celula, (y + quiet) * celula, Math.ceil(celula), Math.ceil(celula));
      }
    }
  }

  function abrirQrAmpliado() {
    if (!estado.cartao) return;
    var overlay = $('#qrAmpliado');
    if (!overlay) return;
    var codigo = estado.cartao.codigo;
    var nome = estado.cartao.nome;
    var codigoEl = $('#qrAmpliadoCodigo');
    var nomeEl = $('#qrAmpliadoNome');
    if (codigoEl) codigoEl.textContent = codigo;
    if (nomeEl) nomeEl.textContent = nome;
    desenharQrReal($('#qrAmpliadoCanvas'), codigo);
    overlay.setAttribute('aria-label', 'QR ampliado do cartão ' + codigo + ', ' + nome + '. Toque para fechar');
    overlay.hidden = false;
    qrAmpliadoAberto = true;
    overlay.focus();
  }

  function fecharQrAmpliado() {
    var overlay = $('#qrAmpliado');
    if (overlay) overlay.hidden = true;
    qrAmpliadoAberto = false;
  }

  function abrirSimQrAmpliado() {
    var overlay = $('#simQrAmpliado');
    if (!overlay) return;
    var codigoEl = $('#simQrAmpliadoCodigo');
    var nomeEl = $('#simQrAmpliadoNome');
    if (codigoEl) codigoEl.textContent = SIM_CARTAO.codigo;
    if (nomeEl) nomeEl.textContent = SIM_CARTAO.nome;
    desenharQrReal($('#simQrAmpliadoCanvas'), SIM_CARTAO.codigo);
    overlay.setAttribute('aria-label', 'QR ampliado do cartão ' + SIM_CARTAO.codigo + ', ' + SIM_CARTAO.nome + '. Toque para fechar');
    overlay.hidden = false;
    overlay.focus();
  }

  function fecharSimQrAmpliado() {
    var overlay = $('#simQrAmpliado');
    if (overlay) overlay.hidden = true;
  }

  function renderPhone() {
    var alvo = $('#phoneContent');
    if (!alvo) return;
    alvo.replaceChildren();
    if (!estado.cartao) {
      var vazio = elem('div', 'phone-vazio');
      vazio.append(elem('strong', null, 'Nenhum cartão na Carteira'));
      vazio.append(elem('p', null, 'Leia o QR da entrada na aba Atendente para criar o cartão fixo do cliente.'));
      alvo.append(vazio);
      return;
    }
    if (visaoCelular === 'receipt') {
      var paga = ultimaComandaPaga();
      if (paga) {
        renderRecibo(alvo, paga);
        return;
      }
    }
    renderCartao(alvo, comandaAtiva());
  }

  function criarCartaoElemento(comanda, cartaoCodigo, cartaoNome, contexto) {
    var template = $('#tplCard');
    if (!template || !comanda) return null;
    var fragmento = template.content.cloneNode(true);
    var raiz = fragmento.firstElementChild;
    if (!raiz) return null;
    var codigoCartao = cartaoCodigo || (estado.cartao && estado.cartao.codigo) || CARTAO_FIXO.codigo;
    var nomeCartao = cartaoNome || (estado.cartao && estado.cartao.nome) || CARTAO_FIXO.nome;
    var ehSimulacao = contexto === 'sim';
    var paga = comanda.status === 'paga';
    var total = paga ? 0 : totalComanda(comanda);
    var totalPago = totalComanda(comanda);
    var numero = pad3(comanda.numero);
    var pagamento = comanda.pagamento || {};

    $('[data-campo="cartao"]', raiz).textContent = codigoCartao;
    $('[data-campo="numero"]', raiz).textContent = 'Nº ' + numero;
    $('[data-campo="total"]', raiz).textContent = reais(total);
    $('[data-campo="cliente"]', raiz).textContent = comanda.cliente || nomeCartao;
    $('[data-campo="statusTexto"]', raiz).textContent = paga ? 'PAGO' : 'EM ABERTO';
    $('[data-campo="codigo"]', raiz).textContent = codigoCartao;
    var status = $('[data-campo="status"]', raiz);
    status.classList.toggle('is-paid', paga);
    var check = $('.pa-check', raiz);
    if (check) {
      if (paga) check.removeAttribute('hidden');
      else check.setAttribute('hidden', '');
    }

    var canvas = $('[data-campo="qr"]', raiz);
    desenharQrReal(canvas, codigoCartao);
    var qrBotao = $('[data-campo="qrBotao"]', raiz);
    var qrAmpliar = $('[data-campo="qrAmpliar"]', raiz);
    var abrirQr = function (evento) {
      if (evento) { evento.preventDefault(); evento.stopPropagation(); }
      if (ehSimulacao) abrirSimQrAmpliado();
      else abrirQrAmpliado();
    };
    if (qrBotao) {
      qrBotao.setAttribute('aria-label', 'Toque para ampliar o QR do cartão ' + codigoCartao);
      qrBotao.addEventListener('click', abrirQr);
    }
    if (qrAmpliar) qrAmpliar.addEventListener('click', abrirQr);

    var ativos = comanda.itens.filter(function (item) { return !item.cancelado; });
    var lista = $('[data-campo="itens"]', raiz);
    var wrap = $('.pa-itens-wrap', raiz);
    var labelItens = $('[data-campo="itensLabel"]', raiz);
    if (paga) {
      if (labelItens) labelItens.textContent = 'SEM PENDÊNCIAS';
      if (lista) lista.remove();
      if (wrap) {
        var zero = elem('div', 'pa-zero');
        zero.append(elem('strong', null, 'Sem pendências — zerado'));
        zero.append(elem('span', null, 'Pronto para a próxima visita'));
        var resumoPag = 'Última: Comanda Nº ' + numero + ' • ' + reais(totalPago);
        if (pagamento.metodoLabel) resumoPag += ' • ' + pagamento.metodoLabel;
        if (pagamento.canalLabel) resumoPag += ' no ' + pagamento.canalLabel;
        if (pagamento.hora) resumoPag += ' • ' + pagamento.hora;
        if (pagamento.verificacao) resumoPag += ' • ' + pagamento.verificacao;
        zero.append(elem('small', null, resumoPag));
        wrap.append(zero);
      }
    } else {
      if (labelItens) labelItens.textContent = 'ITENS DA COMANDA';
      if (!ativos.length) {
        if (lista) lista.remove();
        if (wrap) wrap.append(elem('p', 'pa-itens-vazio', 'Nenhum item lançado'));
      } else if (lista) {
        ativos.forEach(function (item) {
          var li = elem('li');
          var nome = elem('span', 'pi-nome');
          nome.append(elem('span', 'pi-qtd', item.quantidade + '× '), document.createTextNode(item.nome));
          li.append(nome, elem('span', 'pi-valor', reais(item.precoCentavos * item.quantidade)));
          lista.append(li);
        });
      }
    }
    raiz.setAttribute('aria-label', 'Maquete ilustrativa de passe Apple Wallet do cartão ' + codigoCartao + ', comanda ' + numero + ', ' + (paga ? 'paga e zerada' : 'em aberto') + ', total ' + reais(total));
    return raiz;
  }

  function renderCartao(alvo, comanda) {
    var cartao = criarCartaoElemento(comanda);
    if (cartao) alvo.append(cartao);
  }

  function renderRecibo(alvo, comanda) {
    var template = $('#tplRecibo');
    if (!template) return;
    var fragmento = template.content.cloneNode(true);
    var pagamento = comanda.pagamento || {};
    var cartao = estado.cartao || CARTAO_FIXO;
    $('[data-campo="data"]', fragmento).textContent = DATA_EXTENSO;
    $('[data-campo="cartaoRecibo"]', fragmento).textContent = cartao.codigo;
    $('[data-campo="cartaoInfo"]', fragmento).textContent = cartao.codigo;
    $('[data-campo="clienteRecibo"]', fragmento).textContent = comanda.cliente || cartao.nome;
    $('[data-campo="numeroRecibo"]', fragmento).textContent = 'Nº ' + pad3(comanda.numero);
    $('[data-campo="totalRecibo"]', fragmento).textContent = reais(totalComanda(comanda));
    $('[data-campo="verificacao"]', fragmento).textContent = pagamento.verificacao || '—';
    $('[data-campo="forma"]', fragmento).textContent = pagamento.metodoLabel || 'Simulado';
    $('[data-campo="canal"]', fragmento).textContent = pagamento.canalLabel || '—';
    $('[data-campo="horaPagamento"]', fragmento).textContent = pagamento.hora || '—';
    var relogio = $('[data-campo="relogio"]', fragmento);
    if (relogio) relogio.textContent = horaComSegundos();
    alvo.append(fragmento);
  }

  function renderPhoneBotoes() {
    var paga = !!ultimaComandaPaga();
    var aberto = paga && visaoCelular === 'receipt';
    var btnComprovante = $('#btnVerComprovante');
    if (btnComprovante) {
      btnComprovante.disabled = !paga;
      btnComprovante.textContent = aberto ? 'Voltar ao cartão' : 'Ver comprovante';
      btnComprovante.title = !paga
        ? 'Disponível após o pagamento simulado de uma comanda'
        : (aberto ? 'Voltar ao cartão do cliente no iPhone' : 'Mostrar o comprovante PAGO no iPhone');
    }
    var btnProxima = $('#btnProximaVisita');
    if (btnProxima) {
      var ativa = comandaAtiva();
      var pode = !!(estado.cartao && ativa && ativa.status === 'paga');
      btnProxima.disabled = !pode;
      btnProxima.title = !estado.cartao
        ? 'Crie o cartão lendo o QR da entrada na aba Atendente'
        : (ativa && ativa.status === 'aberta'
          ? 'Disponível após a baixa da comanda aberta'
          : 'Abrir uma nova comanda no mesmo cartão (reutiliza o cartão fixo)');
    }
  }

  // ---------------------------------------------------------------------
  // Aba Atendente: leitura do QR do cartão + comanda
  // ---------------------------------------------------------------------
  function renderLeitorAtendente() {
    var alvo = $('#leitorAtendente');
    if (!alvo) return;
    alvo.replaceChildren();
    if (!estado.cartao) {
      var intro = elem('div', 'leitor-onboarding');
      intro.append(elem('p', 'eyebrow', 'Primeiro acesso'));
      intro.append(elem('h2', null, 'Criar cartão fixo lendo o QR da entrada'));
      intro.append(elem('p', 'leitor-desc', 'O cartão é criado uma única vez pelo QR da entrada e reutilizado em todas as noites; ele substitui a comanda de papel. Uma comanda aberta por cartão.'));
      var btnEntrada = botao('Ler QR da entrada (simulado)', 'btn btn-primary');
      btnEntrada.id = 'btnLerQrEntrada';
      btnEntrada.addEventListener('click', criarCartaoEntrada);
      intro.append(btnEntrada);
      intro.append(elem('p', 'leitor-nfc', NFC_NOTA));
      alvo.append(intro);
      return;
    }

    var ativa = comandaAtiva();
    var paga = !!(ativa && ativa.status === 'paga');
    var info = elem('div', 'leitor-info');
    info.append(elem('p', 'eyebrow', 'Cartão fixo do cliente'));
    var id = elem('div', 'leitor-id');
    id.append(elem('strong', null, estado.cartao.codigo), elem('span', null, estado.cartao.nome));
    info.append(id);
    info.append(elem('small', null, 'Criado uma vez pelo QR da entrada (simulado) · reutilizado em todas as noites · uma comanda aberta por cartão'));

    var acoes = elem('div', 'leitor-acoes');
    if (paga) {
      acoes.append(elem('span', 'etapa-chip paga', 'Comanda Nº ' + pad3(ativa.numero) + ' paga • sem pendências'));
      acoes.append(elem('small', null, 'Próxima visita abre uma comanda nova neste mesmo cartão, sem criar outro cartão.'));
    } else if (atendenteEtapa === 'inicio') {
      var btnLer = botao('Ler QR do cartão (simulado)', 'btn btn-primary');
      btnLer.id = 'btnLerQrCartao';
      btnLer.addEventListener('click', function () {
        atendenteEtapa = 'lido';
        renderLeitorAtendente();
      });
      acoes.append(btnLer);
      acoes.append(elem('small', null, 'A leitura mostra o nome do cliente para conferir antes de lançar os itens.'));
    } else if (atendenteEtapa === 'lido') {
      var confere = elem('div', 'confere-nome');
      confere.append(elem('span', 'confere-rotulo', 'QR lido — Cartão ' + estado.cartao.codigo));
      confere.append(elem('strong', 'confere-nome-cliente', estado.cartao.nome));
      confere.append(elem('small', null, 'Confira o nome antes de lançar os itens.'));
      acoes.append(confere);
      var botoes = elem('div', 'confere-acoes');
      var btnConfirmar = botao('Confirmar cliente', 'btn btn-primary');
      btnConfirmar.id = 'btnConfirmarCliente';
      btnConfirmar.addEventListener('click', function () {
        atendenteEtapa = 'confirmado';
        renderTudo();
      });
      var btnCancelarLeitura = botao('Cancelar', 'btn btn-ghost');
      btnCancelarLeitura.id = 'btnCancelarLeitura';
      btnCancelarLeitura.addEventListener('click', function () {
        atendenteEtapa = 'inicio';
        renderLeitorAtendente();
      });
      botoes.append(btnConfirmar, btnCancelarLeitura);
      acoes.append(botoes);
    } else {
      acoes.append(elem('span', 'etapa-chip ok', '✓ Cliente ' + estado.cartao.nome + ' confirmado'));
      acoes.append(elem('small', null, 'Pode lançar itens pelo cardápio. Quem lança os pedidos é o garçom; o cliente não pede pelo celular.'));
    }

    var foot = elem('div', 'leitor-foot');
    foot.append(elem('span', null, 'Leitura por QR (simulada) · ' + NFC_NOTA));
    var btnPrimeiro = botao('Simular 1º acesso (QR da entrada)', 'btn-link');
    btnPrimeiro.id = 'btnSimularPrimeiroAcesso';
    btnPrimeiro.title = 'Recomeça a demo lendo o QR da entrada: recria o cartão fixo BD-0001 e abre a comanda 001 vazia';
    btnPrimeiro.addEventListener('click', criarCartaoEntrada);
    foot.append(btnPrimeiro);

    alvo.append(info, acoes, foot);
  }

  function renderComandaPainel() {
    var numero = $('#comandaNumero');
    var badge = $('#comandaStatus');
    var cliente = $('#comandaCliente');
    var cartaoEl = $('#comandaCartao');
    var dataEl = $('#comandaData');
    var lista = $('#listaItensComanda');
    var contagem = $('#itensContagem');
    var totalEl = $('#comandaTotal');
    var aviso = $('#comandaAviso');
    if (dataEl) dataEl.textContent = DATA_DEMO;

    if (!estado.cartao) {
      if (numero) numero.textContent = '—';
      if (badge) { badge.textContent = 'SEM CARTÃO'; badge.className = 'badge badge-aberta'; }
      if (cliente) cliente.textContent = '—';
      if (cartaoEl) cartaoEl.textContent = '—';
      if (lista) lista.replaceChildren(elem('p', 'empty-state', 'Crie o cartão lendo o QR da entrada na aba Atendente.'));
      if (contagem) contagem.textContent = '0 itens';
      if (totalEl) totalEl.textContent = reais(0);
      if (aviso) aviso.textContent = 'Crie o cartão fixo pela entrada para começar.';
      return;
    }

    var comanda = comandaAtiva();
    if (!comanda) return;
    var paga = comanda.status === 'paga';
    if (numero) numero.textContent = 'Nº ' + pad3(comanda.numero);
    if (badge) {
      badge.textContent = paga ? 'PAGA' : 'EM ABERTO';
      badge.className = 'badge ' + (paga ? 'badge-paga' : 'badge-aberta');
    }
    if (cliente) cliente.textContent = comanda.cliente || estado.cartao.nome;
    if (cartaoEl) cartaoEl.textContent = 'Cartão ' + estado.cartao.codigo;

    if (lista) {
      lista.replaceChildren();
      if (!comanda.itens.length) {
        lista.append(elem('p', 'empty-state', paga
          ? 'Nenhum item lançado nesta comanda.'
          : 'Nenhum item lançado nesta noite. Leia o QR do cartão e confirme o cliente para o garçom lançar os itens.'));
      } else {
        comanda.itens.forEach(function (item) {
          var linha = elem('div', 'item-row' + (item.cancelado ? ' cancelado' : ''));
          var info = elem('div', 'item-row-info');
          var nome = elem('span', 'item-row-nome');
          nome.append(elem('span', 'item-qtd', item.quantidade + '× '), document.createTextNode(item.nome));
          info.append(nome);
          if (item.cancelado) {
            var detalhe = 'Cancelado' + (item.canceladoEm ? ' às ' + item.canceladoEm : '') + ' • motivo: ' + (item.motivoCancelamento || '—');
            info.append(elem('p', 'item-row-motivo', detalhe));
          } else {
            info.append(elem('span', 'item-row-sub', reais(item.precoCentavos) + ' cada'));
          }
          var direita = elem('div', 'item-row-right');
          direita.append(elem('span', 'item-row-valor', reais(item.precoCentavos * item.quantidade)));
          if (!item.cancelado && !paga && podeLancar()) {
            var btnCancelar = botao('Cancelar', 'btn-cancelar');
            btnCancelar.dataset.linhaId = item.linhaId;
            btnCancelar.addEventListener('click', function () { abrirCancelar(item.linhaId); });
            direita.append(btnCancelar);
          }
          linha.append(info, direita);
          lista.append(linha);
        });
      }
    }

    var unidades = unidadesAtivas(comanda);
    if (contagem) contagem.textContent = unidades === 1 ? '1 item' : unidades + ' itens';
    if (totalEl) totalEl.textContent = reais(totalComanda(comanda));
    if (aviso) {
      if (paga) {
        var pag = comanda.pagamento || {};
        aviso.textContent = 'PAGA • ' + (pag.metodoLabel || 'Simulado') + ' no ' + (pag.canalLabel || '—') + ' • ' + (pag.hora || '—') +
          ' • Verificação ' + (pag.verificacao || '—') + ' — sem pendências; use Próxima visita para abrir outra comanda neste cartão.';
      } else {
        aviso.textContent = 'O pagamento é feito no Totem ou no Caixa (simulado). Nunca pague duas vezes.';
      }
    }
  }

  // ---------------------------------------------------------------------
  // Abas Totem e Caixa
  // ---------------------------------------------------------------------
  function criarBillCard(comanda, titulo) {
    var card = elem('div', 'bill-card');
    var head = elem('div', 'bill-head');
    head.append(elem('strong', null, titulo));
    head.append(elem('span', null, 'Cartão ' + ((estado.cartao && estado.cartao.codigo) || CARTAO_FIXO.codigo) + ' • ' + ((comanda && comanda.cliente) || CARTAO_FIXO.nome)));
    card.append(head);
    var ativos = comanda ? comanda.itens.filter(function (item) { return !item.cancelado; }) : [];
    if (!ativos.length) {
      card.append(elem('p', 'empty-state', 'Nenhum item lançado nesta comanda.'));
    } else {
      var ul = elem('ul', 'bill-itens');
      ativos.forEach(function (item) {
        var li = elem('li');
        var nome = elem('span', 'bill-item-nome');
        nome.append(elem('b', null, item.quantidade + '× ' + item.nome), elem('small', null, reais(item.precoCentavos) + ' cada'));
        li.append(nome, elem('span', 'bill-item-valor', reais(item.precoCentavos * item.quantidade)));
        ul.append(li);
      });
      card.append(ul);
    }
    var total = elem('div', 'bill-total');
    total.append(elem('span', null, 'Total'), elem('strong', null, reais(totalComanda(comanda))));
    card.append(total);
    card.append(elem('p', 'bill-nota', 'Valores iguais aos do cardápio oficial. Pagamento simulado, sem cobrança real.'));
    return card;
  }

  function renderOperacao(alvo, canal) {
    if (!alvo) return;
    alvo.replaceChildren();
    var isTotem = canal === 'totem';
    var lido = isTotem ? totemLeitura : caixaLeitura;
    var head = elem('div', 'op-head');
    var titulo = elem('div');
    titulo.append(elem('p', 'eyebrow', isTotem ? 'Totem · autoatendimento' : 'Caixa · recebimento'), elem('h2', null, isTotem ? 'Pagar no totem' : 'Receber no caixa'));
    head.append(titulo, elem('span', 'mini-sim', 'Pagamento simulado'));
    alvo.append(head);

    if (!estado.cartao) {
      alvo.append(elem('p', 'empty-state', 'Nenhum cartão criado ainda. Crie o cartão lendo o QR da entrada na aba Atendente.'));
      return;
    }

    if (!lido) {
      var leitor = elem('div', 'op-leitor');
      var txt = elem('div');
      txt.append(elem('strong', null, 'Leia o QR do cartão para ver a conta'), elem('small', null, isTotem
        ? 'Leitura simulada no totem. Pagamento por Pix ou cartão de crédito (simulado, sem coletar dados).'
        : 'Leitura simulada no caixa. Recebimento em dinheiro, cartão ou Pix (simulado).'));
      var btnLer = botao('Ler QR do cartão (simulado)', 'btn btn-primary');
      btnLer.id = isTotem ? 'btnLerQrTotem' : 'btnLerQrCaixa';
      btnLer.addEventListener('click', function () {
        if (isTotem) totemLeitura = true; else caixaLeitura = true;
        renderOperacao(alvo, canal);
      });
      leitor.append(txt, btnLer);
      alvo.append(leitor);
      return;
    }

    var comanda = comandaAtiva();
    var lidoBox = elem('div', 'op-lido');
    lidoBox.append(elem('span', 'chip-ok', 'QR lido'), elem('strong', null, estado.cartao.nome + ' • Cartão ' + estado.cartao.codigo));
    alvo.append(lidoBox);

    if (!comanda) {
      alvo.append(elem('p', 'empty-state', 'Nenhuma comanda aberta neste cartão.'));
      return;
    }

    if (comanda.status === 'paga') {
      var pag = comanda.pagamento || {};
      var resultado = elem('div', 'op-resultado pago');
      if (pag.canal === canal) {
        resultado.append(
          elem('strong', null, isTotem ? 'Pagamento aprovado no totem — baixa automática realizada' : 'Recebimento registrado no caixa — baixa realizada'),
          elem('span', null, (pag.metodoLabel || 'Simulado') + ' • ' + reais(totalComanda(comanda)) + ' • ' + (pag.hora || '—') + ' • Código ' + (pag.verificacao || '—'))
        );
      } else {
        resultado.append(
          elem('strong', null, 'Conta já paga no ' + (pag.canalLabel || '—') + ' — sem pendências'),
          elem('span', null, (pag.metodoLabel || 'Simulado') + ' • ' + reais(totalComanda(comanda)) + ' • ' + (pag.hora || '—') + ' • Código ' + (pag.verificacao || '—') + '. ' + (isTotem ? 'O totem' : 'O caixa') + ' não cobra duas vezes.')
        );
      }
      alvo.append(resultado);
      alvo.append(criarBillCard(comanda, 'Conta — Comanda Nº ' + pad3(comanda.numero) + ' (paga)'));
      alvo.append(elem('p', 'op-nota-dupla', 'Comanda já baixada: nenhum pagamento adicional é possível neste cartão.'));
      return;
    }

    alvo.append(criarBillCard(comanda, 'Conta — Comanda Nº ' + pad3(comanda.numero)));
    var total = totalComanda(comanda);
    var pagarBox = elem('div', 'op-pagar');
    if (total <= 0) {
      pagarBox.append(elem('p', 'empty-state', 'Comanda sem itens para pagar. O garçom precisa lançar o consumo no cardápio.'));
    } else {
      pagarBox.append(elem('p', 'op-pagar-titulo', isTotem
        ? 'Escolha a forma de pagamento simulada (sem coletar dados):'
        : 'Escolha como o caixa recebe (simulado):'));
      var acoes = elem('div', 'op-pagar-acoes');
      if (isTotem) {
        var bPix = botao('Pagar com Pix (simulado)', 'btn btn-primary');
        bPix.id = 'btnTotemPix';
        bPix.addEventListener('click', function () { pagarComanda('pix_simulado', 'totem'); });
        var bCred = botao('Pagar com cartão de crédito (simulado)', 'btn btn-ghost');
        bCred.id = 'btnTotemCredito';
        bCred.addEventListener('click', function () { pagarComanda('credito_simulado', 'totem'); });
        acoes.append(bPix, bCred);
        pagarBox.append(acoes);
        pagarBox.append(elem('p', 'hint', 'Pagamento 100% simulado: nenhum dado de cartão é coletado e nenhum valor real é cobrado. A baixa é automática.'));
      } else {
        var bDin = botao('Receber em dinheiro (simulado)', 'btn btn-primary');
        bDin.id = 'btnCaixaDinheiro';
        bDin.addEventListener('click', function () { pagarComanda('dinheiro_simulado', 'caixa'); });
        var bCart = botao('Receber no cartão (simulado)', 'btn btn-ghost');
        bCart.id = 'btnCaixaCartao';
        bCart.addEventListener('click', function () { pagarComanda('cartao_simulado', 'caixa'); });
        var bCaixaPix = botao('Receber no Pix (simulado)', 'btn btn-ghost');
        bCaixaPix.id = 'btnCaixaPix';
        bCaixaPix.addEventListener('click', function () { pagarComanda('pix_simulado', 'caixa'); });
        acoes.append(bDin, bCart, bCaixaPix);
        pagarBox.append(acoes);
        pagarBox.append(elem('p', 'hint', 'Recebimento simulado: sem dados reais, sem troco real e sem cobrança. A baixa é feita no caixa; o totem não cobra de novo.'));
      }
    }
    alvo.append(pagarBox);
  }

  function renderTotem() { renderOperacao($('#totemConteudo'), 'totem'); }
  function renderCaixa() { renderOperacao($('#caixaConteudo'), 'caixa'); }

  function renderOperacaoAtiva() {
    if (abaAtiva === 'totem') renderTotem();
    else if (abaAtiva === 'caixa') renderCaixa();
  }

  function mostrarAba(aba) {
    if (aba !== 'atendente' && aba !== 'totem' && aba !== 'caixa') aba = 'atendente';
    abaAtiva = aba;
    var mapa = {
      atendente: ['#tabAtendente', '#painelAtendente'],
      totem: ['#tabTotem', '#painelTotem'],
      caixa: ['#tabCaixa', '#painelCaixa']
    };
    Object.keys(mapa).forEach(function (chave) {
      var tab = $(mapa[chave][0]);
      var painel = $(mapa[chave][1]);
      var ativo = chave === aba;
      if (tab) {
        tab.classList.toggle('is-active', ativo);
        tab.setAttribute('aria-selected', ativo ? 'true' : 'false');
        tab.tabIndex = ativo ? 0 : -1;
      }
      if (painel) painel.hidden = !ativo;
    });
  }

  // ---------------------------------------------------------------------
  // Fechamento do dia (simulado) — separa Totem e Caixa
  // ---------------------------------------------------------------------
  function calcularFechamento() {
    var comandas = estado.comandas;
    var pagas = comandas.filter(function (c) { return c.status === 'paga'; });
    var abertas = comandas.filter(function (c) { return c.status === 'aberta'; });
    var totalVendido = pagas.reduce(function (soma, c) { return soma + totalComanda(c); }, 0);
    var canais = ['totem', 'caixa'].map(function (canal) {
      var doCanal = pagas.filter(function (c) { return c.pagamento && c.pagamento.canal === canal; });
      var formas = METODOS_POR_CANAL[canal].map(function (id) {
        var doMetodo = doCanal.filter(function (c) { return c.pagamento && c.pagamento.metodo === id; });
        return {
          rotulo: METODOS[id],
          quantidade: doMetodo.length,
          total: doMetodo.reduce(function (soma, c) { return soma + totalComanda(c); }, 0)
        };
      });
      return {
        id: canal,
        rotulo: CANAIS[canal] + ' (simulado)',
        quantidade: doCanal.length,
        total: doCanal.reduce(function (soma, c) { return soma + totalComanda(c); }, 0),
        formas: formas
      };
    });
    var cancelamentos = [];
    comandas.forEach(function (c) {
      c.itens.forEach(function (item) {
        if (!item.cancelado) return;
        cancelamentos.push({
          numero: c.numero,
          nome: item.nome,
          quantidade: item.quantidade,
          subtotal: item.precoCentavos * item.quantidade,
          motivo: item.motivoCancelamento || '—',
          hora: item.canceladoEm || '—'
        });
      });
    });
    return {
      pagas: pagas,
      abertas: abertas,
      totalVendido: totalVendido,
      totalAberto: abertas.reduce(function (soma, c) { return soma + totalComanda(c); }, 0),
      canais: canais,
      cancelamentos: cancelamentos,
      totalCancelado: cancelamentos.reduce(function (soma, item) { return soma + item.subtotal; }, 0)
    };
  }

  function criarFcard(rotulo, valor, detalhe, destaque) {
    var card = elem('div', 'fcard' + (destaque ? ' destaque' : ''));
    card.append(elem('span', null, rotulo), elem('strong', null, valor), elem('small', null, detalhe));
    return card;
  }

  function criarBlocoFechamento(titulo) {
    var bloco = elem('div', 'fechamento-bloco');
    bloco.append(elem('h3', null, titulo));
    return bloco;
  }

  function criarTabelaFechamento(formas, totalQuantidade, totalValor, rotuloTotal) {
    var tabela = elem('table', 'tabela-fechamento');
    var thead = elem('thead');
    var trHead = elem('tr');
    ['Forma', 'Comandas', 'Total'].forEach(function (t) { trHead.append(elem('th', null, t)); });
    thead.append(trHead);
    var tbody = elem('tbody');
    formas.forEach(function (forma) {
      var tr = elem('tr');
      tr.append(elem('th', null, forma.rotulo), elem('td', null, String(forma.quantidade)), elem('td', null, reais(forma.total)));
      tbody.append(tr);
    });
    var tfoot = elem('tfoot');
    var trFoot = elem('tr');
    trFoot.append(elem('th', null, rotuloTotal), elem('td', null, String(totalQuantidade)), elem('td', null, reais(totalValor)));
    tfoot.append(trFoot);
    tabela.append(thead, tbody, tfoot);
    return tabela;
  }

  function renderFechamento() {
    var alvo = $('#fechamentoConteudo');
    if (!alvo) return;
    var dados = calcularFechamento();
    alvo.replaceChildren();

    var stats = elem('div', 'fechamento-stats');
    stats.append(
      criarFcard('Total vendido (simulado)', reais(dados.totalVendido), dados.pagas.length + (dados.pagas.length === 1 ? ' comanda paga' : ' comandas pagas'), true),
      criarFcard('Comandas pagas', String(dados.pagas.length), reais(dados.totalVendido), false),
      criarFcard('Comandas em aberto', String(dados.abertas.length), reais(dados.totalAberto), false),
      criarFcard('Cancelamentos', String(dados.cancelamentos.length), reais(dados.totalCancelado), false)
    );
    alvo.append(stats);

    var blocoCanais = criarBlocoFechamento('Totem x Caixa (separados)');
    var canaisWrap = elem('div', 'fechamento-canais');
    dados.canais.forEach(function (canal) {
      var card = elem('div', 'fechamento-canal');
      var topo = elem('div', 'fechamento-canal-topo');
      topo.append(elem('strong', null, canal.rotulo), elem('span', null, reais(canal.total)));
      card.append(topo);
      card.append(elem('p', 'fechamento-canal-sub', canal.quantidade + (canal.quantidade === 1 ? ' comanda paga neste canal' : ' comandas pagas neste canal')));
      card.append(criarTabelaFechamento(canal.formas, canal.quantidade, canal.total, 'Subtotal ' + canal.rotulo));
      canaisWrap.append(card);
    });
    blocoCanais.append(canaisWrap);
    alvo.append(blocoCanais);

    var cols = elem('div', 'fechamento-cols');
    var blocoPagas = criarBlocoFechamento('Comandas pagas');
    var listaPagas = elem('ul', 'lista-fechamento');
    if (!dados.pagas.length) {
      listaPagas.append(elem('li', 'fechamento-vazio', 'Nenhuma comanda paga neste dia.'));
    } else {
      dados.pagas.forEach(function (c) {
        var pag = c.pagamento || {};
        var li = elem('li');
        var info = elem('div', 'lf-info');
        info.append(elem('strong', null, 'Nº ' + pad3(c.numero) + ' • Cartão ' + ((estado.cartao && estado.cartao.codigo) || '—')), elem('small', null, (pag.metodoLabel || 'Simulado') + ' no ' + (pag.canalLabel || '—') + ' • ' + (pag.verificacao || '—') + ' • ' + (pag.hora || '—')));
        li.append(info, elem('span', 'lf-valor', reais(totalComanda(c))));
        listaPagas.append(li);
      });
    }
    blocoPagas.append(listaPagas);

    var blocoAbertas = criarBlocoFechamento('Comandas em aberto');
    var listaAbertas = elem('ul', 'lista-fechamento');
    if (!dados.abertas.length) {
      listaAbertas.append(elem('li', 'fechamento-vazio', 'Nenhuma comanda em aberto.'));
    } else {
      dados.abertas.forEach(function (c) {
        var li = elem('li');
        var info = elem('div', 'lf-info');
        info.append(elem('strong', null, 'Nº ' + pad3(c.numero) + ' • ' + (c.cliente || '—')), elem('small', null, unidadesAtivas(c) + (unidadesAtivas(c) === 1 ? ' item ativo' : ' itens ativos')));
        li.append(info, elem('span', 'lf-valor', reais(totalComanda(c))));
        listaAbertas.append(li);
      });
    }
    blocoAbertas.append(listaAbertas);
    cols.append(blocoPagas, blocoAbertas);
    alvo.append(cols);

    var blocoCancelamentos = criarBlocoFechamento('Cancelamentos');
    var listaCancelamentos = elem('ul', 'lista-fechamento');
    if (!dados.cancelamentos.length) {
      listaCancelamentos.append(elem('li', 'fechamento-vazio', 'Nenhum item cancelado neste dia.'));
    } else {
      dados.cancelamentos.forEach(function (item) {
        var li = elem('li');
        var info = elem('div', 'lf-info');
        info.append(elem('strong', null, item.quantidade + '× ' + item.nome + ' • Nº ' + pad3(item.numero)), elem('small', null, 'Motivo: ' + item.motivo + ' • ' + item.hora));
        li.append(info, elem('span', 'lf-valor', reais(item.subtotal)));
        listaCancelamentos.append(li);
      });
    }
    blocoCancelamentos.append(listaCancelamentos);
    alvo.append(blocoCancelamentos);
  }

  function abrirFechamento() {
    renderFechamento();
    var modal = $('#modalFechamento');
    if (!modal) return;
    if (typeof modal.showModal === 'function') { if (!modal.open) modal.showModal(); }
    else modal.setAttribute('open', 'open');
  }

  function fecharFechamento() {
    var modal = $('#modalFechamento');
    if (!modal) return;
    if (modal.open) modal.close();
    else modal.removeAttribute('open');
  }

  // ---------------------------------------------------------------------
  // Simulação em cenas (não lê nem altera o estado do modo livre)
  // ---------------------------------------------------------------------
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SIM_CARTAO = { codigo: 'BD-0001', nome: 'Cliente Demo' };
  var SIM_HAMBURGUER = { itemId: 'bd-frango', nome: 'BD Frango', precoCentavos: 3400 };
  var SIM_CAIPIRINHA = { itemId: 'caipirinha', nome: 'Caipirinha', precoCentavos: 2200 };
  var SIM_QTD_CAIPIRINHA = 4;

  function criarIconeDog() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 713 350');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#dog-mark');
    svg.append(use);
    return svg;
  }

  function simItens() {
    return [
      { linhaId: 'sim-1', itemId: SIM_HAMBURGUER.itemId, nome: SIM_HAMBURGUER.nome, precoCentavos: SIM_HAMBURGUER.precoCentavos, quantidade: 1, cancelado: false },
      { linhaId: 'sim-2', itemId: SIM_CAIPIRINHA.itemId, nome: SIM_CAIPIRINHA.nome, precoCentavos: SIM_CAIPIRINHA.precoCentavos, quantidade: SIM_QTD_CAIPIRINHA, cancelado: false }
    ];
  }

  function totalSim() {
    return simItens().reduce(function (soma, item) {
      return soma + item.precoCentavos * item.quantidade;
    }, 0);
  }

  function simComanda(numero, comItens, paga, pagamentoExtra) {
    var comanda = {
      numero: numero || 1,
      cliente: SIM_CARTAO.nome,
      cartaoCodigo: SIM_CARTAO.codigo,
      status: paga ? 'paga' : 'aberta',
      itens: comItens ? simItens() : [],
      pagamento: null
    };
    if (paga) {
      comanda.pagamento = {
        metodo: 'pix_simulado',
        metodoLabel: 'Pix (simulado)',
        canal: 'totem',
        canalLabel: 'Totem',
        verificacao: 'BDV-7K3M2Q',
        data: DATA_DEMO,
        hora: '18:52',
        simulado: true
      };
      if (pagamentoExtra) {
        Object.keys(pagamentoExtra).forEach(function (chave) { comanda.pagamento[chave] = pagamentoExtra[chave]; });
      }
    }
    return comanda;
  }

  function criarStatusSim(hora) {
    var status = elem('div', 'sim-status');
    status.append(elem('span', null, hora), elem('span', null, '5G ▮▮▮'));
    return status;
  }

  function criarAppRowSim(quando) {
    var row = elem('div', 'sim-app-row');
    var icon = elem('span', 'sim-app-icon');
    icon.append(criarIconeDog());
    row.append(icon, elem('span', null, 'Carteira'), elem('span', 'sim-when', quando));
    return row;
  }

  function criarTelaBloqueadaSim(hora, classeNotif) {
    var lock = elem('div', 'sim-lock');
    lock.append(criarStatusSim(hora));
    lock.append(elem('div', 'sim-lock-date', 'terça-feira, 22 de dezembro'));
    lock.append(elem('div', 'sim-lock-time', hora));
    var notificacao = elem('div', 'sim-notificacao nova' + (classeNotif ? ' ' + classeNotif : ''));
    notificacao.append(criarAppRowSim('agora'));
    lock.append(notificacao);
    return { lock: lock, notificacao: notificacao };
  }

  function criarMiniQrSim(texto, rotulo) {
    var mini = elem('div', 'sim-lido-qr');
    var canvas = document.createElement('canvas');
    canvas.width = 232;
    canvas.height = 232;
    canvas.setAttribute('aria-label', rotulo || ('QR code do cartão ' + texto));
    desenharQrReal(canvas, texto);
    mini.append(canvas);
    return mini;
  }

  function criarListaSimItens() {
    var lista = elem('ul', 'sim-checkout-itens');
    simItens().forEach(function (item) {
      var li = elem('li', 'sim-checkout-item');
      var nome = elem('span', 'sim-checkout-nome');
      nome.append(elem('b', null, item.quantidade + '× ' + item.nome), elem('small', null, reais(item.precoCentavos) + ' cada'));
      li.append(nome, elem('span', 'sim-checkout-valor', reais(item.precoCentavos * item.quantidade)));
      lista.append(li);
    });
    return lista;
  }

  function criarSimHead(alvo, eyebrow, titulo, badge) {
    var head = elem('div', 'sim-totem-head');
    var wrap = elem('div');
    wrap.append(elem('p', 'eyebrow', eyebrow), elem('h3', null, titulo));
    head.append(wrap, elem('span', 'sim-totem-badge', badge));
    alvo.append(head);
  }

  function renderSimChega(alvo) {
    var lock = elem('div', 'sim-lock');
    lock.append(criarStatusSim('18:40'));
    lock.append(elem('div', 'sim-lock-date', 'terça-feira, 22 de dezembro'));
    lock.append(elem('div', 'sim-lock-time', '18:40'));
    var sugestao = elem('div', 'sim-lock-suggestion');
    sugestao.append(criarAppRowSim('agora'));
    sugestao.append(elem('strong', null, 'Você está perto do Black Dog'));
    sugestao.append(elem('p', null, 'Leia o QR da entrada para criar seu cartão fixo. Pedidos, só com o garçom.'));
    lock.append(sugestao);
    alvo.append(lock);
  }

  function renderSimAdicionar(alvo) {
    var lock = elem('div', 'sim-lock');
    lock.append(criarStatusSim('18:41'));
    var sheet = elem('div', 'sim-sheet');
    sheet.append(elem('div', 'sim-grabber'));
    sheet.append(elem('h3', null, 'Adicionar passe à Carteira'));
    sheet.append(elem('p', 'sim-sheet-sub', 'Black Dog English Pub · cartão fixo do cliente'));
    var preview = elem('div', 'sim-sheet-preview');
    var icon = elem('span', 'sim-app-icon');
    icon.append(criarIconeDog());
    var info = elem('div', 'sim-sheet-preview-info');
    info.append(elem('strong', null, 'Black Dog · Cartão BD-0001'), elem('span', null, 'Cliente Demo — só mostra o consumo'), elem('b', null, 'R$ 0,00'));
    preview.append(icon, info);
    sheet.append(preview);
    sheet.append(elem('div', 'sim-sheet-add', 'Adicionar passe à Carteira'));
    sheet.append(elem('p', 'sim-sheet-note', 'Ilustração — não é o app da Apple. A Carteira não faz pedidos: quem lança é o garçom.'));
    lock.append(sheet);
    alvo.append(lock);
  }

  function renderSimCarteira(alvo, comanda) {
    var wrap = elem('div', 'sim-wallet');
    var head = elem('div', 'sim-wallet-head');
    head.append(elem('span', null, 'Carteira'), elem('span', null, '•••'));
    wrap.append(head);
    var cartao = criarCartaoElemento(comanda, SIM_CARTAO.codigo, SIM_CARTAO.nome, 'sim');
    if (cartao) wrap.append(cartao);
    alvo.append(wrap);
  }

  function renderSimQrAmpliado(alvo) {
    var tela = elem('div', 'sim-qr-cena');
    tela.append(elem('span', 'qra-topo', 'Cartão Black Dog · leitura do garçom'));
    var qrWrap = elem('span', 'qra-qr');
    var canvas = document.createElement('canvas');
    canvas.width = 696;
    canvas.height = 696;
    canvas.setAttribute('aria-label', 'QR code do cartão BD-0001');
    desenharQrReal(canvas, SIM_CARTAO.codigo);
    qrWrap.append(canvas);
    tela.append(qrWrap);
    tela.append(elem('strong', 'qra-codigo', SIM_CARTAO.codigo));
    tela.append(elem('span', 'qra-nome', SIM_CARTAO.nome));
    tela.append(elem('span', 'qra-fechar', 'Toque para fechar'));
    alvo.append(tela);
  }

  function renderSimCartaoFixo(alvo) {
    renderSimCarteira(alvo, simComanda(1, false, false));
  }

  function renderSimAtendente(alvo) {
    criarSimHead(alvo, 'Atendente · Black Dog', 'Ler QR do cartão', 'Simulado');
    var card = elem('div', 'sim-totem-card');
    var lido = elem('div', 'sim-lido');
    lido.append(criarMiniQrSim('BD-0001', 'QR ilustrativo do cartão fixo BD-0001'));
    var lidoInfo = elem('div', 'sim-lido-info');
    lidoInfo.append(elem('span', 'sim-scan-ok', 'QR lido'), elem('strong', null, 'Cartão BD-0001'));
    lido.append(lidoInfo);
    card.append(lido);
    var confere = elem('div', 'sim-confere');
    confere.append(elem('span', 'sim-confere-rotulo', 'Confira o nome'));
    confere.append(elem('strong', 'sim-confere-nome', 'Cliente Demo'));
    confere.append(elem('small', null, 'O atendente confere o nome antes de lançar os itens.'));
    card.append(confere);
    var ok = elem('div', 'sim-totem-ok');
    ok.append(elem('strong', null, 'Cliente confirmado ✓'), elem('span', null, 'Pode lançar os itens; o cliente não faz pedidos pelo celular.'));
    card.append(ok);
    alvo.append(card, elem('p', 'sim-totem-mini', 'O QR do cartão é fixo do cliente e lido pelo atendente a cada noite.'));
  }

  function renderSimNotificacaoHamburguer(alvo) {
    var tela = criarTelaBloqueadaSim('18:46');
    tela.notificacao.append(elem('strong', null, 'Comanda 001 atualizada'));
    tela.notificacao.append(elem('p', null, 'Novo total: ' + reais(SIM_HAMBURGUER.precoCentavos)));
    tela.notificacao.append(elem('small', null, 'Garçom lançou 1× ' + SIM_HAMBURGUER.nome));
    alvo.append(tela.lock);
  }

  function renderSimNotificacaoCaipirinha(alvo) {
    var tela = criarTelaBloqueadaSim('18:48');
    tela.notificacao.append(elem('strong', null, 'Comanda 001 atualizada'));
    tela.notificacao.append(elem('p', null, 'Novo total: ' + reais(totalSim())));
    tela.notificacao.append(elem('small', null, 'Garçom lançou ' + SIM_QTD_CAIPIRINHA + '× ' + SIM_CAIPIRINHA.nome));
    alvo.append(tela.lock);
  }

  function renderSimConsumo(alvo) {
    renderSimCarteira(alvo, simComanda(1, true, false));
  }

  function renderSimTotemCheckout(alvo) {
    criarSimHead(alvo, 'Totem · Black Dog', 'Conta do cartão', 'Modo demonstração');
    var card = elem('div', 'sim-totem-card');
    var lido = elem('div', 'sim-lido');
    lido.append(criarMiniQrSim('BD-0001', 'QR ilustrativo do cartão fixo BD-0001'));
    var lidoInfo = elem('div', 'sim-lido-info');
    lidoInfo.append(elem('span', 'sim-scan-ok', 'QR lido'), elem('strong', null, 'Cliente Demo • BD-0001'));
    lido.append(lidoInfo);
    card.append(lido);
    var info = elem('div', 'sim-totem-info');
    info.append(criarListaSimItens());
    var totalRow = elem('div', 'sim-totem-total');
    totalRow.append(elem('span', null, 'Total'), elem('strong', null, reais(totalSim())));
    info.append(totalRow);
    var pag = elem('div', 'sim-pagamento');
    pag.append(elem('span', 'sim-pagamento-rotulo', 'Forma de pagamento no totem'));
    var opcoes = elem('div', 'sim-pagamento-opcoes');
    opcoes.append(elem('span', 'sim-pagamento-opt sel', 'Pix (simulado)'), elem('span', 'sim-pagamento-opt alt', 'Cartão de crédito (simulado)'));
    pag.append(opcoes);
    info.append(pag);
    card.append(info);
    alvo.append(card, elem('p', 'sim-totem-mini', 'Pix ou cartão de crédito simulados: sem coletar dados e sem cobrança real.'));
  }

  function renderSimPix(alvo) {
    criarSimHead(alvo, 'Totem · Black Dog', 'Pix simulado', 'Simulado');
    var card = elem('div', 'sim-totem-card');
    card.append(elem('div', 'sim-pix-fake', 'QR Pix ilustrativo e falso — não pague'));
    var scan = elem('div', 'sim-scan sim-scan-pix');
    var canvas = document.createElement('canvas');
    canvas.width = 232;
    canvas.height = 232;
    canvas.setAttribute('aria-label', 'QR Pix ilustrativo e simulado — não é um Pix real');
    desenharQrIlustrativo(canvas, 'PIX-SIMULADO-NAO-PAGUE-BD-0001');
    var linha = elem('div', 'sim-scan-line');
    linha.setAttribute('aria-hidden', 'true');
    scan.append(canvas, linha, elem('span', 'sim-scan-fake', 'Simulado'));
    card.append(scan);
    var totalRow = elem('div', 'sim-totem-total');
    totalRow.append(elem('span', null, 'Total'), elem('strong', null, reais(totalSim())));
    card.append(totalRow);
    var proc = elem('div', 'sim-pix-proc');
    proc.append(elem('strong', null, 'Processando pagamento simulado…'));
    var barra = elem('div', 'sim-pix-barra');
    barra.append(elem('span'));
    proc.append(barra, elem('small', null, 'Aguardando confirmação simulada do Pix. Nada será cobrado.'));
    card.append(proc);
    alvo.append(card, elem('p', 'sim-totem-mini', 'O QR acima é uma ilustração: não funciona em app de banco.'));
  }

  function renderSimTotemAprovado(alvo) {
    var comanda = simComanda(1, true, true);
    var pagamento = comanda.pagamento || {};
    criarSimHead(alvo, 'Totem · Black Dog', 'Pagamento aprovado', 'Modo demonstração');
    var card = elem('div', 'sim-totem-card');
    var selo = elem('div', 'sim-aprovado-selo');
    selo.append(elem('span', 'sim-aprovado-icone', '✓'));
    var seloTexto = elem('div');
    seloTexto.append(elem('strong', null, 'Pagamento simulado aprovado'), elem('span', null, 'Pix (simulado) • ' + reais(totalComanda(comanda)) + ' • baixa automática'));
    selo.append(seloTexto);
    card.append(selo);
    var info = elem('div', 'sim-totem-info');
    var row1 = elem('div', 'sim-totem-row');
    row1.append(elem('span', null, 'Comanda'), elem('strong', null, 'Nº 001 • Cartão BD-0001'));
    var row2 = elem('div', 'sim-totem-row');
    row2.append(elem('span', null, 'Forma'), elem('strong', null, 'Pix (simulado)'));
    var row3 = elem('div', 'sim-totem-row');
    row3.append(elem('span', null, 'Código'), elem('strong', 'mono', pagamento.verificacao || '—'));
    var total = elem('div', 'sim-totem-total');
    total.append(elem('span', null, 'Total'), elem('strong', null, reais(totalComanda(comanda))));
    var ok = elem('div', 'sim-totem-ok');
    ok.append(elem('strong', null, 'Baixa automática realizada'), elem('span', null, 'Nenhuma cobrança real. A comanda 001 foi baixada e o cartão fica PAGO e zerado.'));
    info.append(row1, row2, row3, total, ok);
    card.append(info);
    alvo.append(card, elem('p', 'sim-totem-mini', 'Pix apenas simulado: aprovado sem cobrança de verdade.'));
  }

  function renderSimPago(alvo) {
    renderSimCarteira(alvo, simComanda(1, true, true));
  }

  function renderSimProxima(alvo) {
    renderSimCarteira(alvo, simComanda(2, false, false));
  }

  function renderSimNotificacaoSegunda(alvo) {
    var tela = criarTelaBloqueadaSim('18:57');
    tela.notificacao.append(elem('strong', null, 'Comanda 002 atualizada'));
    tela.notificacao.append(elem('p', null, 'Novo total: ' + reais(totalSim())));
    tela.notificacao.append(elem('small', null, 'Garçom lançou 1× BD Frango e ' + SIM_QTD_CAIPIRINHA + '× ' + SIM_CAIPIRINHA.nome));
    alvo.append(tela.lock);
  }

  function renderSimCaixaCheckout(alvo) {
    criarSimHead(alvo, 'Caixa · Black Dog', 'Recebimento no caixa', 'Modo demonstração');
    var card = elem('div', 'sim-totem-card');
    var lido = elem('div', 'sim-lido');
    lido.append(criarMiniQrSim('BD-0001', 'QR ilustrativo do cartão fixo BD-0001'));
    var lidoInfo = elem('div', 'sim-lido-info');
    lidoInfo.append(elem('span', 'sim-scan-ok', 'QR lido'), elem('strong', null, 'Cliente Demo • BD-0001'));
    lido.append(lidoInfo);
    card.append(lido);
    var info = elem('div', 'sim-totem-info');
    info.append(criarListaSimItens());
    var totalRow = elem('div', 'sim-totem-total');
    totalRow.append(elem('span', null, 'Total'), elem('strong', null, reais(totalSim())));
    info.append(totalRow);
    var pag = elem('div', 'sim-pagamento');
    pag.append(elem('span', 'sim-pagamento-rotulo', 'Forma de recebimento'));
    var opcoes = elem('div', 'sim-pagamento-opcoes sim-pagamento-tres');
    opcoes.append(elem('span', 'sim-pagamento-opt sel', 'Dinheiro (simulado)'), elem('span', 'sim-pagamento-opt alt', 'Cartão (simulado)'), elem('span', 'sim-pagamento-opt alt', 'Pix (simulado)'));
    pag.append(opcoes);
    info.append(pag);
    card.append(info);
    alvo.append(card, elem('p', 'sim-totem-mini', 'Dinheiro, cartão ou Pix simulados: sem dados reais. O caixa dá a baixa e o totem não cobra de novo.'));
  }

  function renderSimCaixaBaixa(alvo) {
    var comanda = simComanda(2, true, true, { metodo: 'dinheiro_simulado', metodoLabel: 'Dinheiro (simulado)', canal: 'caixa', canalLabel: 'Caixa', verificacao: 'BDV-4M8Q2T', hora: '18:58' });
    var pagamento = comanda.pagamento || {};
    criarSimHead(alvo, 'Caixa · Black Dog', 'Baixa no caixa', 'Modo demonstração');
    var card = elem('div', 'sim-totem-card');
    var selo = elem('div', 'sim-aprovado-selo');
    selo.append(elem('span', 'sim-aprovado-icone', '✓'));
    var seloTexto = elem('div');
    seloTexto.append(elem('strong', null, 'Recebimento simulado • baixa realizada'), elem('span', null, 'Dinheiro (simulado) • ' + reais(totalComanda(comanda))));
    selo.append(seloTexto);
    card.append(selo);
    var info = elem('div', 'sim-totem-info');
    var row1 = elem('div', 'sim-totem-row');
    row1.append(elem('span', null, 'Comanda'), elem('strong', null, 'Nº 002 • Cartão BD-0001'));
    var row2 = elem('div', 'sim-totem-row');
    row2.append(elem('span', null, 'Forma'), elem('strong', null, 'Dinheiro (simulado)'));
    var row3 = elem('div', 'sim-totem-row');
    row3.append(elem('span', null, 'Código'), elem('strong', 'mono', pagamento.verificacao || '—'));
    var total = elem('div', 'sim-totem-total');
    total.append(elem('span', null, 'Total'), elem('strong', null, reais(totalComanda(comanda))));
    var ok = elem('div', 'sim-totem-ok');
    ok.append(elem('strong', null, 'Totem não cobra de novo'), elem('span', null, 'A comanda 002 foi baixada no caixa; nenhuma cobrança real.'));
    info.append(row1, row2, row3, total, ok);
    card.append(info);
    alvo.append(card, elem('p', 'sim-totem-mini', 'Alternativa concluída: pagamento recebido no caixa e baixa registrada.'));
  }

  function renderSimPago2(alvo) {
    renderSimCarteira(alvo, simComanda(2, true, true, { metodo: 'dinheiro_simulado', metodoLabel: 'Dinheiro (simulado)', canal: 'caixa', canalLabel: 'Caixa', verificacao: 'BDV-4M8Q2T', hora: '18:58' }));
  }

  var SIM_CENAS = [
    { id: 'chega', classe: 'sim-scene-lock', titulo: 'Cliente chega e lê o QR da entrada', legenda: 'Ao chegar, o cliente lê o QR da entrada e cria uma única vez o cartão fixo BD-0001 (Cliente Demo).', render: renderSimChega },
    { id: 'adicionar', classe: 'sim-scene-sheet', titulo: 'Adicionar passe à Carteira', legenda: 'O cartão fixo BD-0001 entra na Carteira com R$ 0,00; ele é reutilizado em todas as noites e a Carteira não faz pedidos.', render: renderSimAdicionar },
    { id: 'cartao-fixo', classe: 'sim-scene-wallet', titulo: 'Cartão fixo na Carteira', legenda: 'O cartão BD-0001 abre a comanda 001 desta noite com R$ 0,00; uma comanda aberta por cartão.', render: renderSimCartaoFixo },
    { id: 'qr-ampliado', classe: 'sim-scene-qr', titulo: 'QR ampliado para o garçom ler', legenda: 'O cliente toca no QR do cartão e mostra a tela ampliada para o garçom ler; é a única ação no celular e não há pedidos pelo cliente.', render: renderSimQrAmpliado },
    { id: 'atendente', classe: 'sim-scene-totem', titulo: 'Atendente lê o QR do cartão', legenda: 'O atendente lê o QR do cartão (simulado), confere o nome Cliente Demo, confirma e só então lança os itens.', render: renderSimAtendente },
    { id: 'hamburguer', classe: 'sim-scene-lock', titulo: 'Garçom lança o hambúrguer', legenda: 'Quem lança os pedidos é o garçom: após ler o QR e confirmar Cliente Demo, lança 1× BD Frango (R$ 34,00). O iPhone só recebe a notificação.', render: renderSimNotificacaoHamburguer },
    { id: 'caipirinhas', classe: 'sim-scene-lock', titulo: 'Garçom lança as caipirinhas', legenda: 'Quem lança os pedidos é o garçom: lança 4× Caipirinha (R$ 22,00 cada). O iPhone só recebe a notificação com o novo total de R$ 122,00.', render: renderSimNotificacaoCaipirinha },
    { id: 'consumo', classe: 'sim-scene-wallet', titulo: 'Cliente confere o consumo', legenda: 'O cliente só confere o consumo no cartão: 1× BD Frango (R$ 34,00) + 4× Caipirinha (R$ 88,00) = R$ 122,00; pedidos, só pelo garçom.', render: renderSimConsumo },
    { id: 'totem', classe: 'sim-scene-totem', titulo: 'Totem lê o QR e mostra a conta', legenda: 'No totem, o cliente lê o QR do cartão e vê a conta da comanda 001; escolhe Pix ou cartão de crédito (simulado, sem coletar dados).', render: renderSimTotemCheckout },
    { id: 'pix', classe: 'sim-scene-totem', titulo: 'Pix simulado no totem', legenda: 'No totem, o Pix é apenas simulado: QR ilustrativo e falso, processando sem cobrança real.', render: renderSimPix },
    { id: 'aprovado', classe: 'sim-scene-totem', titulo: 'Totem aprova e dá baixa', legenda: 'O totem aprova o pagamento simulado e dá baixa automática na comanda 001; o cartão já fica PAGO e sem pendências.', render: renderSimTotemAprovado },
    { id: 'pago', classe: 'sim-scene-wallet', titulo: 'Cartão PAGO e zerado', legenda: 'Após a baixa, o cartão BD-0001 mostra PAGO e sem pendências (zerado, R$ 0,00), pronto para a próxima visita.', render: renderSimPago },
    { id: 'proxima', classe: 'sim-scene-wallet', titulo: 'Próxima visita no mesmo cartão', legenda: 'Próxima visita: o mesmo cartão BD-0001 abre uma nova comanda (002), sem criar outro cartão; uma comanda aberta por cartão.', render: renderSimProxima },
    { id: 'segunda-notif', classe: 'sim-scene-lock', titulo: 'Segunda visita: garçom lança', legenda: 'Na segunda visita, o garçom lê o mesmo cartão BD-0001 e lança 1× BD Frango e 4× Caipirinha (R$ 122,00) na comanda 002.', render: renderSimNotificacaoSegunda },
    { id: 'caixa', classe: 'sim-scene-totem', titulo: 'Alternativa: Caixa lê o QR', legenda: 'Alternativa: no caixa, o operador lê o QR do cartão e vê a mesma conta; o recebimento pode ser em dinheiro, cartão ou Pix (simulado).', render: renderSimCaixaCheckout },
    { id: 'caixa-baixa', classe: 'sim-scene-totem', titulo: 'Caixa recebe e dá baixa', legenda: 'O caixa recebe em dinheiro (simulado) e dá baixa na comanda 002; o totem não cobra de novo.', render: renderSimCaixaBaixa },
    { id: 'pago2', classe: 'sim-scene-wallet', titulo: 'Cartão PAGO e zerado de novo', legenda: 'Baixa concluída: o cartão BD-0001 fica novamente PAGO e zerado (R$ 0,00), pronto para a próxima visita.', render: renderSimPago2 }
  ];

  function construirProgressoSim() {
    var wrap = $('#simProgresso');
    if (!wrap) return;
    wrap.replaceChildren();
    SIM_CENAS.forEach(function (cena, indice) {
      var dot = botao('', 'sim-dot');
      dot.setAttribute('aria-label', 'Ir para cena ' + (indice + 1) + ': ' + cena.titulo);
      dot.addEventListener('click', function () {
        if (simTocando) pausarSimulacao();
        irParaCenaSim(indice);
      });
      wrap.append(dot);
    });
  }

  function atualizarControlesSim() {
    var total = SIM_CENAS.length;
    var dots = document.querySelectorAll('#simProgresso .sim-dot');
    dots.forEach(function (dot, indice) {
      if (indice === simCenaAtual) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    var contador = $('#simContador');
    if (contador) contador.textContent = 'Cena ' + (simCenaAtual + 1) + ' de ' + total;
    var voltar = $('#btnSimVoltar');
    if (voltar) voltar.disabled = simCenaAtual === 0;
    var avancar = $('#btnSimAvancar');
    if (avancar) avancar.disabled = simCenaAtual === total - 1;
    var play = $('#btnSimPlay');
    if (play) play.textContent = simTocando ? 'Pausar' : 'Reproduzir';
  }

  function irParaCenaSim(indice) {
    if (!SIM_CENAS.length) return;
    fecharSimQrAmpliado();
    simCenaAtual = Math.max(0, Math.min(SIM_CENAS.length - 1, indice));
    var cena = SIM_CENAS[simCenaAtual];
    var alvo = $('#simCena');
    if (!alvo) return;
    alvo.className = 'sim-scene ' + (cena.classe || '');
    alvo.replaceChildren();
    cena.render(alvo);
    var titulo = $('#simLegendaTitulo');
    if (titulo) titulo.textContent = cena.titulo;
    var legenda = $('#simLegenda');
    if (legenda) legenda.textContent = cena.legenda;
    atualizarControlesSim();
    tickRelogios();
  }

  function agendarSimProximo() {
    if (simTimer) { window.clearTimeout(simTimer); simTimer = null; }
    if (!simTocando) return;
    simTimer = window.setTimeout(function () {
      simTimer = null;
      if (!simTocando) return;
      if (simCenaAtual >= SIM_CENAS.length - 1) {
        pausarSimulacao();
        return;
      }
      irParaCenaSim(simCenaAtual + 1);
      if (simTocando) agendarSimProximo();
    }, 3600);
  }

  function pausarSimulacao() {
    simTocando = false;
    if (simTimer) { window.clearTimeout(simTimer); simTimer = null; }
    atualizarControlesSim();
  }

  function alternarReproducaoSim() {
    if (simTocando) {
      pausarSimulacao();
      return;
    }
    if (simCenaAtual >= SIM_CENAS.length - 1) irParaCenaSim(0);
    simTocando = true;
    atualizarControlesSim();
    agendarSimProximo();
  }

  function avancarSim() {
    if (simCenaAtual >= SIM_CENAS.length - 1) return;
    if (simTocando) pausarSimulacao();
    irParaCenaSim(simCenaAtual + 1);
  }

  function voltarSim() {
    if (simCenaAtual <= 0) return;
    if (simTocando) pausarSimulacao();
    irParaCenaSim(simCenaAtual - 1);
  }

  function abrirSimulacao() {
    var overlay = $('#simulacao');
    if (!overlay) return;
    esconderBannerCelular();
    pausarSimulacao();
    fecharSimQrAmpliado();
    simCenaAtual = 0;
    simTocando = false;
    construirProgressoSim();
    overlay.hidden = false;
    document.body.classList.add('sim-aberta');
    irParaCenaSim(0);
    var fechar = $('#btnFecharSimulacao');
    if (fechar) fechar.focus();
  }

  function fecharSimulacao() {
    pausarSimulacao();
    fecharSimQrAmpliado();
    var overlay = $('#simulacao');
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('sim-aberta');
    var botaoSim = $('#btnSimulacao');
    if (botaoSim) botaoSim.focus();
  }

  // ---------------------------------------------------------------------
  // Relógios e render geral
  // ---------------------------------------------------------------------
  function tickRelogios() {
    var curto = horaAtual();
    var completo = horaComSegundos();
    var relogioCelular = $('#phoneClock');
    if (relogioCelular) relogioCelular.textContent = curto;
    document.querySelectorAll('[data-campo="relogio"], [data-campo="simRelogio"]').forEach(function (el) { el.textContent = completo; });
  }

  function renderTudo() {
    renderPhone();
    renderPhoneBotoes();
    renderLeitorAtendente();
    renderComandaPainel();
    renderMenu(true);
    renderTotem();
    renderCaixa();
  }

  function configurarEventos() {
    var btnComprovante = $('#btnVerComprovante');
    if (btnComprovante) btnComprovante.addEventListener('click', verComprovante);
    var btnProxima = $('#btnProximaVisita');
    if (btnProxima) btnProxima.addEventListener('click', proximaVisita);
    var btnFechamento = $('#btnFechamento');
    if (btnFechamento) btnFechamento.addEventListener('click', abrirFechamento);
    var btnReiniciar = $('#btnReiniciar');
    if (btnReiniciar) btnReiniciar.addEventListener('click', reiniciarDemo);

    ['atendente', 'totem', 'caixa'].forEach(function (aba) {
      var id = aba === 'atendente' ? '#tabAtendente' : (aba === 'totem' ? '#tabTotem' : '#tabCaixa');
      var tab = $(id);
      if (!tab) return;
      tab.addEventListener('click', function () {
        mostrarAba(aba);
        renderOperacaoAtiva();
      });
    });

    var filtro = $('#filtroCategoria');
    if (filtro) filtro.addEventListener('change', function () { renderMenu(false); });
    var busca = $('#buscaMenu');
    if (busca) busca.addEventListener('input', function () { renderMenu(false); });

    var formCancelar = $('#formCancelar');
    if (formCancelar) formCancelar.addEventListener('submit', confirmarCancelamento);
    var fecharCancelar1 = $('#btnFecharCancelar');
    if (fecharCancelar1) fecharCancelar1.addEventListener('click', fecharCancelar);
    var voltarCancelar = $('#btnVoltarCancelar');
    if (voltarCancelar) voltarCancelar.addEventListener('click', fecharCancelar);
    var modalCancelar = $('#modalCancelar');
    if (modalCancelar) {
      modalCancelar.addEventListener('click', function (evento) { if (evento.target === modalCancelar) fecharCancelar(); });
      modalCancelar.addEventListener('close', function () { linhaCancelandoId = null; });
    }

    var fecharFechamentoBtn = $('#btnFecharFechamento');
    if (fecharFechamentoBtn) fecharFechamentoBtn.addEventListener('click', fecharFechamento);
    var modalFechamento = $('#modalFechamento');
    if (modalFechamento) {
      modalFechamento.addEventListener('click', function (evento) { if (evento.target === modalFechamento) fecharFechamento(); });
    }

    var btnSimulacao = $('#btnSimulacao');
    if (btnSimulacao) btnSimulacao.addEventListener('click', abrirSimulacao);
    var btnFecharSimulacao = $('#btnFecharSimulacao');
    if (btnFecharSimulacao) btnFecharSimulacao.addEventListener('click', fecharSimulacao);
    var btnSimVoltar = $('#btnSimVoltar');
    if (btnSimVoltar) btnSimVoltar.addEventListener('click', voltarSim);
    var btnSimAvancar = $('#btnSimAvancar');
    if (btnSimAvancar) btnSimAvancar.addEventListener('click', avancarSim);
    var btnSimPlay = $('#btnSimPlay');
    if (btnSimPlay) btnSimPlay.addEventListener('click', alternarReproducaoSim);

    var qrOverlay = $('#qrAmpliado');
    if (qrOverlay) qrOverlay.addEventListener('click', fecharQrAmpliado);
    var simQrOverlay = $('#simQrAmpliado');
    if (simQrOverlay) simQrOverlay.addEventListener('click', fecharSimQrAmpliado);

    document.addEventListener('keydown', function (evento) {
      if (evento.key === 'Escape' && qrAmpliadoAberto) {
        evento.preventDefault();
        fecharQrAmpliado();
        return;
      }
      var overlay = $('#simulacao');
      if (!overlay || overlay.hidden) return;
      if (evento.key === 'Escape') {
        evento.preventDefault();
        var simQr = $('#simQrAmpliado');
        if (simQr && !simQr.hidden) fecharSimQrAmpliado();
        else fecharSimulacao();
      } else if (evento.key === 'ArrowRight') {
        evento.preventDefault();
        avancarSim();
      } else if (evento.key === 'ArrowLeft') {
        evento.preventDefault();
        voltarSim();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    configurarEventos();
    mostrarAba('atendente');
    renderTudo();
    salvarEstado();
    tickRelogios();
    window.setInterval(tickRelogios, 250);
    carregarMenu();
  });
})();

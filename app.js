(function () {
  'use strict';

  var STORAGE_KEY = 'blackdog-demo-state-v1';
  var DATA_DEMO = '22/12/2026';
  var DATA_EXTENSO = 'terça-feira, 22 de dezembro de 2026';
  var DATA_CURTA = '22/12';
  var ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var METODOS = {
    pix_simulado: 'Pix (simulado)',
    cartao_simulado: 'Cartão (simulado)'
  };

  var formatadorMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  var menuData = null;
  var estado = carregarEstado();
  var visaoCelular = 'card';
  var linhaCancelandoId = null;
  var toastTimer = null;
  var bannerTimer = null;
  var bannerAnimId = null;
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
  // Estado (memória + localStorage)
  // ---------------------------------------------------------------------
  function estadoInicial() {
    return {
      versao: 1,
      proximoNumero: 43,
      ativaId: 'c042',
      comandas: [{
        id: 'c042',
        numero: 42,
        cliente: 'Visitante',
        status: 'aberta',
        itens: [
          { linhaId: 'l-042-1', itemId: 'bd-pulled-pork', nome: 'BD Pulled Pork', precoCentavos: 3600, quantidade: 1, cancelado: false, motivoCancelamento: null, canceladoEm: null },
          { linhaId: 'l-042-2', itemId: 'bd-burguer', nome: 'BD Burguer', precoCentavos: 4100, quantidade: 1, cancelado: false, motivoCancelamento: null, canceladoEm: null },
          { linhaId: 'l-042-3', itemId: 'suco-amazonique', nome: 'Suco Amazonique', precoCentavos: 1000, quantidade: 1, cancelado: false, motivoCancelamento: null, canceladoEm: null }
        ],
        pagamento: null
      }]
    };
  }

  function estadoValido(obj) {
    if (!obj || typeof obj !== 'object' || obj.versao !== 1) return false;
    if (!Array.isArray(obj.comandas) || !obj.comandas.length) return false;
    if (!Number.isInteger(obj.proximoNumero) || obj.proximoNumero < 1) return false;
    if (!obj.comandas.some(function (c) { return c && c.id === obj.ativaId; })) return false;
    for (var i = 0; i < obj.comandas.length; i++) {
      var c = obj.comandas[i];
      if (!c || typeof c.id !== 'string' || !Number.isInteger(c.numero) || typeof c.cliente !== 'string') return false;
      if (c.status !== 'aberta' && c.status !== 'paga') return false;
      if (!Array.isArray(c.itens)) return false;
      for (var j = 0; j < c.itens.length; j++) {
        var it = c.itens[j];
        if (!it || typeof it.linhaId !== 'string' || typeof it.nome !== 'string' || !Number.isInteger(it.precoCentavos) || !Number.isInteger(it.quantidade)) return false;
      }
      if (c.status === 'paga' && (!c.pagamento || typeof c.pagamento.verificacao !== 'string')) return false;
    }
    return true;
  }

  function carregarEstado() {
    try {
      var bruto = window.localStorage.getItem(STORAGE_KEY);
      if (bruto) {
        var obj = JSON.parse(bruto);
        if (estadoValido(obj)) return obj;
      }
    } catch (erro) { /* sem localStorage: segue só em memória */ }
    return estadoInicial();
  }

  function salvarEstado() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(estado)); } catch (erro) { /* memória apenas */ }
  }

  function comandaAtiva() {
    return estado.comandas.find(function (c) { return c.id === estado.ativaId; }) || estado.comandas[estado.comandas.length - 1];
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

  function comandaEstaAberta() {
    var c = comandaAtiva();
    return !!(c && c.status === 'aberta');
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
  // Banner de notificação no iPhone (modo livre) + animação do total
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
    var podeLancar = comandaEstaAberta();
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
        } else if (!podeLancar) {
          btn.disabled = true;
          btn.title = 'A comanda ativa está paga. Crie uma nova comanda no celular para lançar itens.';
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
  // Ações do garçom / celular
  // ---------------------------------------------------------------------
  function adicionarItem(item) {
    var comanda = comandaAtiva();
    if (!comanda) return;
    if (comanda.status !== 'aberta') {
      mostrarToast('Comanda paga não aceita novos itens. Crie uma nova comanda no celular.');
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
    mostrarToast(item.nome + ' lançado na comanda ' + pad3(comanda.numero));
    mostrarBannerCelular(
      'Comanda ' + pad3(comanda.numero) + ' atualizada',
      item.nome + ' lançado',
      'Novo total',
      totalAntes,
      totalComanda(comanda)
    );
  }

  function abrirCancelar(linhaId) {
    var comanda = comandaAtiva();
    if (!comanda || comanda.status !== 'aberta') return;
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

  function pagar(metodo) {
    var comanda = comandaAtiva();
    if (!comanda) return;
    if (comanda.status === 'paga') { mostrarToast('Esta comanda já está paga.'); return; }
    if (!METODOS[metodo]) return;
    var total = totalComanda(comanda);
    if (total <= 0) { mostrarToast('Comanda sem itens não pode ser paga.'); return; }
    comanda.status = 'paga';
    comanda.pagamento = {
      metodo: metodo,
      metodoLabel: METODOS[metodo],
      verificacao: gerarVerificacao(),
      hora: horaAtual(),
      simulado: true
    };
    salvarEstado();
    renderTudo();
    mostrarToast('Pagamento simulado aprovado: ' + METODOS[metodo] + ' • ' + reais(total));
    mostrarBannerCelular(
      'Pagamento simulado aprovado',
      METODOS[metodo] + ' • comprovante liberado',
      'Total pago',
      0,
      total
    );
  }

  function criarNovaComanda() {
    var numero = estado.proximoNumero;
    var id = 'c' + pad3(numero);
    while (estado.comandas.some(function (c) { return c.id === id; })) {
      numero += 1;
      id = 'c' + pad3(numero);
    }
    var nova = {
      id: id,
      numero: numero,
      cliente: 'Visitante ' + pad3(numero),
      status: 'aberta',
      itens: [],
      pagamento: null
    };
    estado.comandas.push(nova);
    estado.ativaId = nova.id;
    estado.proximoNumero = numero + 1;
    visaoCelular = 'card';
    esconderBannerCelular();
    salvarEstado();
    renderTudo();
    mostrarToast('Comanda ' + pad3(numero) + ' criada para ' + nova.cliente + ' (nome fictício, sem telefone)');
  }

  function verComprovante() {
    var comanda = comandaAtiva();
    if (!comanda || comanda.status !== 'paga') return;
    visaoCelular = visaoCelular === 'receipt' ? 'card' : 'receipt';
    renderPhone();
    renderPhoneBotoes();
  }

  function reiniciarDemo() {
    estado = estadoInicial();
    visaoCelular = 'card';
    linhaCancelandoId = null;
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
    var listaCardapio = $('#listaCardapio');
    if (listaCardapio) listaCardapio.scrollTop = 0;
    var listaItens = $('#listaItensComanda');
    if (listaItens) listaItens.scrollTop = 0;
    mostrarToast('Demonstração reiniciada — comanda 042 em aberto com R$ 87,00');
  }

  // ---------------------------------------------------------------------
  // iPhone: cartão Apple Wallet + comprovante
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

  function renderPhone() {
    var alvo = $('#phoneContent');
    if (!alvo) return;
    alvo.replaceChildren();
    var comanda = comandaAtiva();
    if (!comanda) return;
    if (visaoCelular === 'receipt' && comanda.status === 'paga') {
      renderRecibo(alvo, comanda);
    } else {
      renderCartao(alvo, comanda);
    }
  }

  function criarCartaoElemento(comanda) {
    var template = $('#tplCard');
    if (!template) return null;
    var fragmento = template.content.cloneNode(true);
    var raiz = fragmento.firstElementChild;
    if (!raiz) return null;
    var total = totalComanda(comanda);
    var paga = comanda.status === 'paga';
    var numero = pad3(comanda.numero);
    var codigo = 'BD-' + numero;

    $('[data-campo="numero"]', raiz).textContent = numero;
    $('[data-campo="total"]', raiz).textContent = reais(total);
    $('[data-campo="cliente"]', raiz).textContent = comanda.cliente;
    $('[data-campo="statusTexto"]', raiz).textContent = paga ? 'PAGO' : 'EM ABERTO';
    $('[data-campo="codigo"]', raiz).textContent = codigo;
    var status = $('[data-campo="status"]', raiz);
    status.classList.toggle('is-paid', paga);
    var check = $('.pa-check', raiz);
    if (check) {
      if (paga) check.removeAttribute('hidden');
      else check.setAttribute('hidden', '');
    }

    var canvas = $('[data-campo="qr"]', raiz);
    desenharQrIlustrativo(canvas, codigo);

    var ativos = comanda.itens.filter(function (item) { return !item.cancelado; });
    var lista = $('[data-campo="itens"]', raiz);
    if (!ativos.length) {
      var wrap = $('.pa-itens-wrap', raiz);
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
    raiz.setAttribute('aria-label', 'Maquete ilustrativa de passe Apple Wallet storeCard da comanda ' + numero + ', ' + (paga ? 'pago' : 'em aberto') + ', total ' + reais(total));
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
    $('[data-campo="data"]', fragmento).textContent = DATA_EXTENSO;
    $('[data-campo="numeroRecibo"]', fragmento).textContent = 'Nº ' + pad3(comanda.numero);
    $('[data-campo="totalRecibo"]', fragmento).textContent = reais(totalComanda(comanda));
    $('[data-campo="verificacao"]', fragmento).textContent = pagamento.verificacao || '—';
    $('[data-campo="forma"]', fragmento).textContent = pagamento.metodoLabel || 'Simulado';
    $('[data-campo="horaPagamento"]', fragmento).textContent = pagamento.hora || '—';
    var relogio = $('[data-campo="relogio"]', fragmento);
    if (relogio) relogio.textContent = horaComSegundos();
    alvo.append(fragmento);
  }

  // Controles da demonstração ficam fora do iPhone; a tela do aparelho não tem botões.
  function renderPhoneBotoes() {
    var comanda = comandaAtiva();
    var paga = !!(comanda && comanda.status === 'paga');
    var btnComprovante = $('#btnVerComprovante');
    if (!btnComprovante) return;
    var aberto = paga && visaoCelular === 'receipt';
    btnComprovante.disabled = !paga;
    btnComprovante.textContent = aberto ? 'Voltar ao cartão' : 'Ver comprovante';
    btnComprovante.title = !paga
      ? 'Disponível após o pagamento simulado da comanda ativa'
      : (aberto ? 'Voltar ao cartão da comanda ativa no iPhone' : 'Mostrar o comprovante PAGO da comanda ativa no iPhone');
  }

  // ---------------------------------------------------------------------
  // Painel do garçom: comanda ativa
  // ---------------------------------------------------------------------
  function renderComandaPainel() {
    var comanda = comandaAtiva();
    if (!comanda) return;
    var paga = comanda.status === 'paga';

    $('#comandaNumero').textContent = 'Nº ' + pad3(comanda.numero);
    var badge = $('#comandaStatus');
    badge.textContent = paga ? 'PAGA' : 'EM ABERTO';
    badge.className = 'badge ' + (paga ? 'badge-paga' : 'badge-aberta');
    $('#comandaCliente').textContent = comanda.cliente;
    var dataEl = $('#comandaData');
    if (dataEl) dataEl.textContent = DATA_DEMO;

    var lista = $('#listaItensComanda');
    lista.replaceChildren();
    if (!comanda.itens.length) {
      lista.append(elem('p', 'empty-state', 'Nenhum item lançado ainda. Escolha os itens no cardápio ao lado.'));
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
        if (!item.cancelado && !paga) {
          var btnCancelar = botao('Cancelar', 'btn-cancelar');
          btnCancelar.dataset.linhaId = item.linhaId;
          btnCancelar.addEventListener('click', function () { abrirCancelar(item.linhaId); });
          direita.append(btnCancelar);
        }
        linha.append(info, direita);
        lista.append(linha);
      });
    }

    var unidades = unidadesAtivas(comanda);
    var contagem = $('#itensContagem');
    if (contagem) contagem.textContent = unidades === 1 ? '1 item' : unidades + ' itens';
    $('#comandaTotal').textContent = reais(totalComanda(comanda));

    var total = totalComanda(comanda);
    var btnPix = $('#btnPagarPix');
    var btnCartao = $('#btnPagarCartao');
    var aviso = $('#pagamentoAviso');
    var box = $('#pagamentoBox');
    box.classList.toggle('paga', paga);
    if (paga) {
      btnPix.disabled = true;
      btnCartao.disabled = true;
      var pag = comanda.pagamento || {};
      aviso.textContent = 'PAGA • ' + (pag.metodoLabel || 'Simulado') + ' • ' + (pag.hora || '—') +
        ' • Verificação ' + (pag.verificacao || '—') + ' — comprovante liberado no celular.';
    } else {
      btnPix.disabled = !(total > 0);
      btnCartao.disabled = !(total > 0);
      aviso.textContent = total > 0
        ? 'Pagamento simulado. Nenhum valor real será cobrado.'
        : 'Lance ao menos um item para liberar o pagamento simulado.';
    }
  }

  // ---------------------------------------------------------------------
  // Fechamento do dia (simulado)
  // ---------------------------------------------------------------------
  function calcularFechamento() {
    var comandas = estado.comandas;
    var pagas = comandas.filter(function (c) { return c.status === 'paga'; });
    var abertas = comandas.filter(function (c) { return c.status === 'aberta'; });
    var totalVendido = pagas.reduce(function (soma, c) { return soma + totalComanda(c); }, 0);
    var formas = [
      { id: 'pix_simulado', rotulo: 'Pix (simulado)' },
      { id: 'cartao_simulado', rotulo: 'Cartão (simulado)' }
    ].map(function (forma) {
      var doMetodo = pagas.filter(function (c) { return c.pagamento && c.pagamento.metodo === forma.id; });
      return {
        rotulo: forma.rotulo,
        quantidade: doMetodo.length,
        total: doMetodo.reduce(function (soma, c) { return soma + totalComanda(c); }, 0)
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
      formas: formas,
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

    var blocoFormas = criarBlocoFechamento('Por forma de pagamento');
    var tabela = elem('table', 'tabela-fechamento');
    var thead = elem('thead');
    var trHead = elem('tr');
    ['Forma', 'Comandas', 'Total'].forEach(function (t) { trHead.append(elem('th', null, t)); });
    thead.append(trHead);
    var tbody = elem('tbody');
    dados.formas.forEach(function (forma) {
      var tr = elem('tr');
      tr.append(elem('th', null, forma.rotulo), elem('td', null, String(forma.quantidade)), elem('td', null, reais(forma.total)));
      tbody.append(tr);
    });
    var tfoot = elem('tfoot');
    var trFoot = elem('tr');
    trFoot.append(elem('th', null, 'Total vendido (simulado)'), elem('td', null, String(dados.pagas.length)), elem('td', null, reais(dados.totalVendido)));
    tfoot.append(trFoot);
    tabela.append(thead, tbody, tfoot);
    blocoFormas.append(tabela);
    alvo.append(blocoFormas);

    var cols = elem('div', 'fechamento-cols');
    var blocoPagas = criarBlocoFechamento('Comandas pagas');
    var listaPagas = elem('ul', 'lista-fechamento');
    if (!dados.pagas.length) {
      listaPagas.append(elem('li', 'fechamento-vazio', 'Nenhuma comanda paga neste dia.'));
    } else {
      dados.pagas.forEach(function (c) {
        var li = elem('li');
        var info = elem('div', 'lf-info');
        info.append(elem('strong', null, 'Nº ' + pad3(c.numero)), elem('small', null, (c.pagamento.metodoLabel || 'Simulado') + ' • ' + (c.pagamento.verificacao || '—') + ' • ' + (c.pagamento.hora || '—')));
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
        info.append(elem('strong', null, 'Nº ' + pad3(c.numero) + ' • ' + c.cliente), elem('small', null, unidadesAtivas(c) + (unidadesAtivas(c) === 1 ? ' item ativo' : ' itens ativos')));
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

  function criarIconeDog() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 713 350');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#dog-mark');
    svg.append(use);
    return svg;
  }

  // Roteiro fixo da simulação — nomes e preços exatos do menu.json:
  // BD Frango (bd-frango) R$ 34,00 e Caipirinha (caipirinha) R$ 22,00 (4 unidades).
  var SIM_HAMBURGUER = { itemId: 'bd-frango', nome: 'BD Frango', precoCentavos: 3400 };
  var SIM_CAIPIRINHA = { itemId: 'caipirinha', nome: 'Caipirinha', precoCentavos: 2200 };
  var SIM_QTD_CAIPIRINHA = 4;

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

  function simComanda(itens, paga) {
    var comanda = {
      numero: 43,
      cliente: 'Visitante 043',
      status: paga ? 'paga' : 'aberta',
      itens: itens ? simItens() : [],
      pagamento: null
    };
    if (paga) {
      comanda.pagamento = {
        metodo: 'pix_simulado',
        metodoLabel: 'Pix (simulado)',
        verificacao: 'BDV-7K3M2Q',
        data: DATA_DEMO,
        hora: '18:52',
        simulado: true
      };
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

  function renderSimPerto(alvo) {
    var lock = elem('div', 'sim-lock');
    lock.append(criarStatusSim('18:42'));
    lock.append(elem('div', 'sim-lock-date', 'terça-feira, 22 de dezembro'));
    lock.append(elem('div', 'sim-lock-time', '18:42'));
    var sugestao = elem('div', 'sim-lock-suggestion');
    sugestao.append(criarAppRowSim('agora'));
    sugestao.append(elem('strong', null, 'Você está perto do Black Dog'));
    sugestao.append(elem('p', null, 'Toque para ver o consumo da comanda 043 na Carteira. Pedidos, só com o garçom.'));
    lock.append(sugestao);
    alvo.append(lock);
  }

  function renderSimAdicionar(alvo) {
    var lock = elem('div', 'sim-lock');
    lock.append(criarStatusSim('18:43'));
    var sheet = elem('div', 'sim-sheet');
    sheet.append(elem('div', 'sim-grabber'));
    sheet.append(elem('h3', null, 'Adicionar passe à Carteira'));
    sheet.append(elem('p', 'sim-sheet-sub', 'Black Dog English Pub · passe da comanda 043'));
    var preview = elem('div', 'sim-sheet-preview');
    var icon = elem('span', 'sim-app-icon');
    icon.append(criarIconeDog());
    var info = elem('div', 'sim-sheet-preview-info');
    info.append(elem('strong', null, 'Black Dog · Comanda 043'), elem('span', null, 'Passe ilustrativo — só mostra o consumo'), elem('b', null, 'R$ 0,00'));
    preview.append(icon, info);
    sheet.append(preview);
    sheet.append(elem('div', 'sim-sheet-add', 'Adicionar passe à Carteira'));
    sheet.append(elem('p', 'sim-sheet-note', 'Ilustração — não é o app da Apple. A Carteira não faz pedidos: quem lança é o garçom.'));
    lock.append(sheet);
    alvo.append(lock);
  }

  function criarSimRecibo(comanda) {
    var pagamento = comanda.pagamento || {};
    var recibo = elem('div', 'sim-recibo');
    var topo = elem('div', 'sim-recibo-top');
    topo.append(elem('span', null, 'Black Dog English Pub · Comprovante'), elem('strong', null, 'PAGO'));
    recibo.append(topo);
    var info = elem('div', 'sim-recibo-info');
    info.append(
      elem('span', null, 'Comanda Nº ' + pad3(comanda.numero)),
      elem('span', null, 'Data ' + (pagamento.data || DATA_DEMO)),
      elem('span', null, 'Hora ' + (pagamento.hora || '—')),
      elem('span', null, 'Total ' + reais(totalComanda(comanda))),
      elem('span', 'mono', 'Código de verificação ' + (pagamento.verificacao || '—'))
    );
    recibo.append(info);
    var relogio = elem('div', 'sim-recibo-clock');
    var hora = elem('strong', null, horaComSegundos());
    hora.setAttribute('data-campo', 'simRelogio');
    relogio.append(elem('span', null, 'Relógio ao vivo'), hora);
    recibo.append(relogio);
    recibo.append(elem('p', 'sim-recibo-nota', 'Mostre na saída. Pagamento simulado — nenhuma cobrança real.'));
    return recibo;
  }

  function renderSimCarteira(alvo, comanda, mostrarRecibo) {
    var wrap = elem('div', 'sim-wallet');
    var head = elem('div', 'sim-wallet-head');
    head.append(elem('span', null, 'Carteira'), elem('span', null, '•••'));
    wrap.append(head);
    var cartao = criarCartaoElemento(comanda);
    if (cartao) wrap.append(cartao);
    if (mostrarRecibo) wrap.append(criarSimRecibo(comanda));
    alvo.append(wrap);
  }

  function renderSimConsumo(alvo) {
    renderSimCarteira(alvo, simComanda(true, false), false);
  }

  function renderSimPago(alvo) {
    renderSimCarteira(alvo, simComanda(true, true), true);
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

  function renderSimNotificacaoHamburguer(alvo) {
    var tela = criarTelaBloqueadaSim('18:46');
    tela.notificacao.append(elem('strong', null, 'Comanda 043 atualizada'));
    tela.notificacao.append(elem('p', null, 'Novo total: ' + reais(SIM_HAMBURGUER.precoCentavos)));
    tela.notificacao.append(elem('small', null, 'Garçom lançou 1× ' + SIM_HAMBURGUER.nome));
    alvo.append(tela.lock);
  }

  function renderSimNotificacaoCaipirinha(alvo) {
    var tela = criarTelaBloqueadaSim('18:48');
    tela.notificacao.append(elem('strong', null, 'Comanda 043 atualizada'));
    tela.notificacao.append(elem('p', null, 'Novo total: ' + reais(totalSim())));
    tela.notificacao.append(elem('small', null, 'Garçom lançou ' + SIM_QTD_CAIPIRINHA + '× ' + SIM_CAIPIRINHA.nome));
    alvo.append(tela.lock);
  }

  function renderSimCheckout(alvo) {
    var head = elem('div', 'sim-totem-head');
    var titulo = elem('div');
    titulo.append(elem('p', 'eyebrow', 'Totem · Black Dog'), elem('h3', null, 'CHECKOUT'));
    head.append(titulo, elem('span', 'sim-totem-badge', 'Modo demonstração'));
    var card = elem('div', 'sim-totem-card');
    var lido = elem('div', 'sim-lido');
    var mini = elem('div', 'sim-lido-qr');
    var miniCanvas = document.createElement('canvas');
    miniCanvas.width = 120;
    miniCanvas.height = 120;
    miniCanvas.setAttribute('aria-label', 'QR ilustrativo da comanda 043');
    desenharQrIlustrativo(miniCanvas, 'BD-043');
    mini.append(miniCanvas);
    var lidoInfo = elem('div', 'sim-lido-info');
    lidoInfo.append(elem('span', 'sim-scan-ok', 'QR lido'), elem('strong', null, 'Comanda Nº 043 • BD-043'));
    lido.append(mini, lidoInfo);
    card.append(lido);
    var info = elem('div', 'sim-totem-info');
    var lista = elem('ul', 'sim-checkout-itens');
    simItens().forEach(function (item) {
      var li = elem('li', 'sim-checkout-item');
      var nome = elem('span', 'sim-checkout-nome');
      var tituloItem = elem('b', null, item.quantidade + '× ' + item.nome);
      nome.append(tituloItem, elem('small', null, reais(item.precoCentavos) + ' cada'));
      li.append(nome, elem('span', 'sim-checkout-valor', reais(item.precoCentavos * item.quantidade)));
      lista.append(li);
    });
    info.append(lista);
    var totalRow = elem('div', 'sim-totem-total');
    totalRow.append(elem('span', null, 'Total'), elem('strong', null, reais(totalSim())));
    info.append(totalRow);
    var pag = elem('div', 'sim-pagamento');
    pag.append(elem('span', 'sim-pagamento-rotulo', 'Forma de pagamento'));
    var opcoes = elem('div', 'sim-pagamento-opcoes');
    opcoes.append(elem('span', 'sim-pagamento-opt sel', 'Pix escolhido'), elem('span', 'sim-pagamento-opt off', 'Cartão'));
    pag.append(opcoes);
    info.append(pag);
    card.append(info);
    alvo.append(head, card, elem('p', 'sim-totem-mini', 'Itens, quantidades, subtotais e total conferem. Nenhuma cobrança real.'));
  }

  function renderSimPix(alvo) {
    var head = elem('div', 'sim-totem-head');
    var titulo = elem('div');
    titulo.append(elem('p', 'eyebrow', 'Totem · Black Dog'), elem('h3', null, 'Pix simulado'));
    head.append(titulo, elem('span', 'sim-totem-badge', 'Simulado'));
    var card = elem('div', 'sim-totem-card');
    card.append(elem('div', 'sim-pix-fake', 'QR Pix ilustrativo e falso — não pague'));
    var scan = elem('div', 'sim-scan sim-scan-pix');
    var canvas = document.createElement('canvas');
    canvas.width = 232;
    canvas.height = 232;
    canvas.setAttribute('aria-label', 'QR Pix ilustrativo e simulado — não é um Pix real');
    desenharQrIlustrativo(canvas, 'PIX-SIMULADO-NAO-PAGUE-BD-043');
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
    alvo.append(head, card, elem('p', 'sim-totem-mini', 'O QR acima é uma ilustração: não funciona em app de banco.'));
  }

  function renderSimTotemAprovado(alvo) {
    var comanda = simComanda(true, true);
    var pagamento = comanda.pagamento || {};
    var head = elem('div', 'sim-totem-head');
    var titulo = elem('div');
    titulo.append(elem('p', 'eyebrow', 'Totem · Black Dog'), elem('h3', null, 'Pagamento aprovado'));
    head.append(titulo, elem('span', 'sim-totem-badge', 'Modo demonstração'));
    var card = elem('div', 'sim-totem-card');
    var selo = elem('div', 'sim-aprovado-selo');
    selo.append(elem('span', 'sim-aprovado-icone', '✓'));
    var seloTexto = elem('div');
    seloTexto.append(elem('strong', null, 'Pagamento simulado aprovado'), elem('span', null, 'Pix (simulado) • ' + reais(totalComanda(comanda))));
    selo.append(seloTexto);
    card.append(selo);
    var info = elem('div', 'sim-totem-info');
    var row1 = elem('div', 'sim-totem-row');
    row1.append(elem('span', null, 'Comanda'), elem('strong', null, 'Nº 043 • BD-043'));
    var row2 = elem('div', 'sim-totem-row');
    row2.append(elem('span', null, 'Forma'), elem('strong', null, 'Pix (simulado)'));
    var row3 = elem('div', 'sim-totem-row');
    row3.append(elem('span', null, 'Código'), elem('strong', 'mono', pagamento.verificacao || '—'));
    var total = elem('div', 'sim-totem-total');
    total.append(elem('span', null, 'Total'), elem('strong', null, reais(totalComanda(comanda))));
    var ok = elem('div', 'sim-totem-ok');
    ok.append(elem('strong', null, 'Nenhuma cobrança real'), elem('span', null, 'Comprovante liberado no celular. O iPhone recebe a notificação na tela bloqueada.'));
    info.append(row1, row2, row3, total, ok);
    card.append(info);
    alvo.append(head, card, elem('p', 'sim-totem-mini', 'Pix apenas simulado: aprovado sem cobrança de verdade.'));
  }

  function renderSimNotificacaoPaga(alvo) {
    var comanda = simComanda(true, true);
    var pagamento = comanda.pagamento || {};
    var tela = criarTelaBloqueadaSim('18:52', 'sim-notificacao-paga');
    tela.notificacao.append(elem('strong', null, 'Pagamento confirmado — comanda paga, está tudo certo'));
    tela.notificacao.append(elem('p', null, 'Comanda 043 • ' + reais(totalComanda(comanda))));
    tela.notificacao.append(elem('small', null, 'Pix simulado • Código de verificação ' + (pagamento.verificacao || '—')));
    alvo.append(tela.lock);
  }

  function renderSimSaida(alvo) {
    var comanda = simComanda(true, true);
    var pagamento = comanda.pagamento || {};
    var head = elem('div', 'sim-totem-head');
    var titulo = elem('div');
    titulo.append(elem('p', 'eyebrow', 'Saída · Conferência'), elem('h3', null, 'Atendente confere'));
    head.append(titulo, elem('span', 'sim-totem-badge', 'Comprovante'));
    var card = elem('div', 'sim-totem-card sim-saida-card');
    var selo = elem('div', 'sim-aprovado-selo');
    selo.append(elem('span', 'sim-aprovado-icone', '✓'));
    var seloTexto = elem('div');
    seloTexto.append(elem('strong', null, 'PAGO • conferido'), elem('span', null, 'Comprovante confere com o cartão na Carteira'));
    selo.append(seloTexto);
    card.append(selo);
    var info = elem('div', 'sim-totem-info');
    var r1 = elem('div', 'sim-totem-row');
    r1.append(elem('span', null, 'Comanda'), elem('strong', null, 'Nº 043 • Visitante 043'));
    var r2 = elem('div', 'sim-totem-row');
    r2.append(elem('span', null, 'Itens'), elem('strong', null, '1× BD Frango • 4× Caipirinha'));
    var r3 = elem('div', 'sim-totem-row');
    r3.append(elem('span', null, 'Pagamento'), elem('strong', null, 'Pix (simulado) • ' + (pagamento.hora || '—')));
    var r4 = elem('div', 'sim-totem-row');
    r4.append(elem('span', null, 'Código de verificação'), elem('strong', 'mono', pagamento.verificacao || '—'));
    var total = elem('div', 'sim-totem-total');
    total.append(elem('span', null, 'Total'), elem('strong', null, reais(totalComanda(comanda))));
    var ok = elem('div', 'sim-totem-ok');
    ok.append(elem('strong', null, 'Atendente confere na saída'), elem('span', null, 'Cartão PAGO e comprovante batem: consumo liberado.'));
    info.append(r1, r2, r3, r4, total, ok);
    card.append(info);
    var relogio = elem('div', 'sim-recibo-clock');
    var hora = elem('strong', null, horaComSegundos());
    hora.setAttribute('data-campo', 'simRelogio');
    relogio.append(elem('span', null, 'Relógio ao vivo'), hora);
    card.append(relogio);
    card.append(elem('p', 'sim-recibo-nota', 'Mostre o comprovante na saída. Pagamento simulado — nenhuma cobrança real.'));
    alvo.append(head, card);
  }

  var SIM_CENAS = [
    { id: 'chega', classe: 'sim-scene-lock', titulo: 'Cliente chega', legenda: 'Ao chegar no pub, o iPhone sugere abrir a comanda 043 na Carteira; o cliente só consulta o consumo.', render: renderSimPerto },
    { id: 'adicionar', classe: 'sim-scene-sheet', titulo: 'Adicionar à Carteira', legenda: 'A Carteira só guarda o passe da comanda 043 com R$ 0,00; ela não faz pedidos — quem lança é o garçom.', render: renderSimAdicionar },
    { id: 'hamburguer', classe: 'sim-scene-lock', titulo: 'Garçom lança o hambúrguer', legenda: 'Quem lança os pedidos é o garçom: 1× BD Frango (R$ 34,00). O iPhone só recebe a notificação com o novo total de R$ 34,00.', render: renderSimNotificacaoHamburguer },
    { id: 'caipirinhas', classe: 'sim-scene-lock', titulo: 'Garçom lança as caipirinhas', legenda: 'Quem lança os pedidos é o garçom: 4× Caipirinha (R$ 22,00 cada). O iPhone só recebe a notificação com o novo total de R$ 122,00.', render: renderSimNotificacaoCaipirinha },
    { id: 'consumo', classe: 'sim-scene-wallet', titulo: 'Cliente confere o consumo', legenda: 'O cliente só confere o consumo no cartão: 1× BD Frango (R$ 34,00) + 4× Caipirinha (R$ 88,00) = R$ 122,00.', render: renderSimConsumo },
    { id: 'checkout', classe: 'sim-scene-totem', titulo: 'CHECKOUT no totem', legenda: 'O cliente faz o CHECKOUT no totem: o QR é lido e o resumo mostra itens, quantidades, subtotais e total; Pix escolhido.', render: renderSimCheckout },
    { id: 'pix', classe: 'sim-scene-totem', titulo: 'Pix simulado', legenda: 'QR Pix ilustrativo e falso: processando pagamento simulado, sem cobrança real.', render: renderSimPix },
    { id: 'aprovado', classe: 'sim-scene-totem', titulo: 'Pagamento aprovado', legenda: 'Pix simulado aprovado no totem; nenhuma cobrança real.', render: renderSimTotemAprovado },
    { id: 'confirmacao', classe: 'sim-scene-lock', titulo: 'Pagamento confirmado', legenda: 'Na tela bloqueada: “Pagamento confirmado — comanda paga, está tudo certo”.', render: renderSimNotificacaoPaga },
    { id: 'pago', classe: 'sim-scene-wallet', titulo: 'Cartão PAGO', legenda: 'Na Wallet: PAGO com data, hora, total de R$ 122,00 e código de verificação.', render: renderSimPago },
    { id: 'saida', classe: 'sim-scene-totem', titulo: 'Atendente confere na saída', legenda: 'O atendente confere o comprovante PAGO e libera a saída.', render: renderSimSaida }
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
    var overlay = $('#simulacao');
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('sim-aberta');
    // Não altera estado, visão do celular nem localStorage do modo livre.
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
    renderComandaPainel();
    renderMenu(true);
  }

  function configurarEventos() {
    var btnCriar = $('#btnCriarComanda');
    if (btnCriar) btnCriar.addEventListener('click', criarNovaComanda);
    var btnComprovante = $('#btnVerComprovante');
    if (btnComprovante) btnComprovante.addEventListener('click', verComprovante);
    var btnPix = $('#btnPagarPix');
    if (btnPix) btnPix.addEventListener('click', function () { pagar('pix_simulado'); });
    var btnCartao = $('#btnPagarCartao');
    if (btnCartao) btnCartao.addEventListener('click', function () { pagar('cartao_simulado'); });
    var btnFechamento = $('#btnFechamento');
    if (btnFechamento) btnFechamento.addEventListener('click', abrirFechamento);
    var btnReiniciar = $('#btnReiniciar');
    if (btnReiniciar) btnReiniciar.addEventListener('click', reiniciarDemo);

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

    document.addEventListener('keydown', function (evento) {
      var overlay = $('#simulacao');
      if (!overlay || overlay.hidden) return;
      if (evento.key === 'Escape') {
        evento.preventDefault();
        fecharSimulacao();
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
    renderTudo();
    tickRelogios();
    window.setInterval(tickRelogios, 250);
    carregarMenu();
  });
})();

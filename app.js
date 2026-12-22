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
    item.cancelado = true;
    item.motivoCancelamento = motivo;
    item.canceladoEm = horaAtual();
    salvarEstado();
    fecharCancelar();
    renderTudo();
    mostrarToast('Item cancelado: ' + item.nome);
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
    salvarEstado();
    renderTudo();
    mostrarToast('Comanda ' + pad3(numero) + ' criada para ' + nova.cliente + ' (nome fictício, sem telefone)');
  }

  function verComprovante() {
    var comanda = comandaAtiva();
    if (!comanda || comanda.status !== 'paga') return;
    visaoCelular = 'receipt';
    renderPhone();
    renderPhoneBotoes();
  }

  function reiniciarDemo() {
    estado = estadoInicial();
    visaoCelular = 'card';
    linhaCancelandoId = null;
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

  function renderCartao(alvo, comanda) {
    var template = $('#tplCard');
    if (!template) return;
    var fragmento = template.content.cloneNode(true);
    var total = totalComanda(comanda);
    var paga = comanda.status === 'paga';
    var numero = pad3(comanda.numero);
    var codigo = 'BD-' + numero;

    $('[data-campo="numero"]', fragmento).textContent = numero;
    $('[data-campo="total"]', fragmento).textContent = reais(total);
    $('[data-campo="cliente"]', fragmento).textContent = comanda.cliente;
    $('[data-campo="statusTexto"]', fragmento).textContent = paga ? 'PAGO' : 'EM ABERTO';
    $('[data-campo="codigo"]', fragmento).textContent = codigo;
    var status = $('[data-campo="status"]', fragmento);
    status.classList.toggle('is-paid', paga);
    var check = $('.pa-check', fragmento);
    if (check) {
      if (paga) check.removeAttribute('hidden');
      else check.setAttribute('hidden', '');
    }

    var canvas = $('[data-campo="qr"]', fragmento);
    desenharQrIlustrativo(canvas, codigo);

    var ativos = comanda.itens.filter(function (item) { return !item.cancelado; });
    var lista = $('[data-campo="itens"]', fragmento);
    if (!ativos.length) {
      var wrap = $('.pa-itens-wrap', fragmento);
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
    var root = $('.pass-apple', fragmento);
    if (root) root.setAttribute('aria-label', 'Maquete ilustrativa de passe Apple Wallet storeCard da comanda ' + numero + ', ' + (paga ? 'pago' : 'em aberto') + ', total ' + reais(total));
    alvo.append(fragmento);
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
    var voltar = $('[data-campo="voltar"]', fragmento);
    if (voltar) voltar.addEventListener('click', function () {
      visaoCelular = 'card';
      renderPhone();
      renderPhoneBotoes();
    });
    alvo.append(fragmento);
  }

  function renderPhoneBotoes() {
    var comanda = comandaAtiva();
    var paga = !!(comanda && comanda.status === 'paga');
    var btnComprovante = $('#btnVerComprovante');
    if (btnComprovante) {
      btnComprovante.disabled = !(paga && visaoCelular !== 'receipt');
      btnComprovante.title = !paga
        ? 'Disponível após o pagamento simulado da comanda ativa'
        : (visaoCelular === 'receipt' ? 'Comprovante aberto no celular' : 'Abrir o comprovante PAGO da comanda ativa');
    }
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
  // Relógios e render geral
  // ---------------------------------------------------------------------
  function tickRelogios() {
    var curto = horaAtual();
    var completo = horaComSegundos();
    var relogioCelular = $('#phoneClock');
    if (relogioCelular) relogioCelular.textContent = curto;
    document.querySelectorAll('[data-campo="relogio"]').forEach(function (el) { el.textContent = completo; });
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
  }

  document.addEventListener('DOMContentLoaded', function () {
    configurarEventos();
    renderTudo();
    tickRelogios();
    window.setInterval(tickRelogios, 250);
    carregarMenu();
  });
})();

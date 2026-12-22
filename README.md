# Black Dog English Pub — Demonstração estática

Site 100% estático (HTML, CSS e JS puros, sem backend) para demonstrar o cartão fixo do cliente: iPhone com o cartão na Apple Wallet à esquerda e as abas **Atendente**, **Totem** e **Caixa** à direita. **Todos os pagamentos são simulados.**

> **Demonstração — pagamentos simulados.** Não há cobrança real, login, banco de dados, autenticação ou coleta de dados pessoais. A página tem `meta robots noindex` e não deve ser publicada sem revisão.

## Rodar localmente

```bash
cd demo
python3 -m http.server 8080
# abra http://localhost:8080
```

Abrir o `index.html` diretamente pelo sistema de arquivos não carrega o `menu.json` por causa da política do navegador; use um servidor estático ou o GitHub Pages.

## O que a demo faz

- **Cartão fixo do cliente (maquete ilustrativa no iPhone)**: passe Apple Wallet `storeCard` com número permanente **BD-0001** e nome fictício **Cliente Demo**. É criado uma vez lendo o QR da entrada (simulado) e reutilizado em todas as noites; cada noite abre uma nova comanda no mesmo cartão, com uma única comanda aberta por vez. O cartão tem um **QR code real** (gerado localmente, codifica somente `BD-0001`) com o botão **Toque para ampliar** — única ação no celular. Ao tocar no QR ou no botão, o QR ocupa a tela do iPhone com fundo branco, `BD-0001`, o nome do cliente e **Toque para fechar**. Continua sem pontos e sem pedidos pelo celular; a tela mostra apenas o cartão, o comprovante quando aberto e as notificações.
- **Abas (fora do iPhone)**: **Atendente** (lê o QR do cartão, mostra o nome para conferir, confirma e lança itens pelo cardápio real; cancelamento com motivo), **Totem** (lê o QR, mostra a conta e paga com Pix ou cartão de crédito simulado, sem coletar dados, com baixa automática) e **Caixa** (lê o QR, mostra a conta e recebe em dinheiro, cartão ou Pix simulado, com baixa). Uma comanda paga nunca é cobrada duas vezes.
- **Pós-baixa e próxima visita**: depois da baixa o cartão mostra **PAGO** e **sem pendências (zerado, R$ 0,00)**, pronto para a próxima visita; o controle **Próxima visita** reutiliza o mesmo cartão BD-0001 e abre uma nova comanda nele. **Ver comprovante** / **Voltar ao cartão** mostra o comprovante PAGO com relógio em movimento.
- **Simulação guiada no iPhone**: dezessete cenas com roteiro fixo usando nomes e preços exatos do cardápio — QR da entrada cria o cartão fixo, **QR ampliado para o garçom ler** (QR real do cartão em tela branca), atendente lê o QR do cartão e confere o nome, garçom lança **1× BD Frango (R$ 34,00)** e **4× Caipirinha (R$ 22,00 cada)** com notificações, cliente confere o consumo, **Totem** (conta, Pix ou crédito simulado, QR Pix ilustrativo e falso, processando, aprovado, baixa automática), cartão PAGO e zerado, **próxima visita no mesmo cartão** com nova comanda, e a **alternativa de pagar no Caixa** (dinheiro, cartão ou Pix simulado) com nova baixa e cartão zerado. Nas cenas de cartão, o QR real também pode ser ampliado ao tocar. Tem **Voltar**, **Reproduzir/Pausar**, **Avançar**, indicador de cenas e legenda curta; no celular (`≤480px`) ocupa a tela inteira. A simulação é só ilustração — não é o app da Apple e não lê nem altera o estado do modo livre.
- **Notificações no modo livre**: cada lançamento do garçom, cancelamento ou pagamento mostra um banner desenhado no iPhone com o total animado.
- **Fechamento do dia (simulado)**: separa **Totem** e **Caixa**, com totais e formas de pagamento de cada canal, comandas pagas, em aberto e cancelamentos. **Reiniciar demonstração** volta ao estado inicial com o cartão BD-0001 e a comanda 001 de exemplo (R$ 87,00). Estado antigo no `localStorage` é ignorado sem quebrar a página.
- **NFC**: fase futura, depende de aprovação da Apple e leitor certificado. Nada de NFC é simulado como disponível.

## Arquivos e recursos

- `index.html`, `styles.css`, `app.js`: a demo; nenhum dado de usuário é inserido via `innerHTML` (texto sempre por `textContent`).
- `menu.json`: cardápio real usado na demonstração (categorias, itens e preços em centavos).
- Recursos externos permitidos: fontes Google Fonts (Fraunces e Inter) e imagens do domínio `blackdogpub.com.br` (logo e fotos). O `menu.json` é servido do próprio site.

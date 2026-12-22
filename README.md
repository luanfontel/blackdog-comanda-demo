# Black Dog English Pub — Demonstração estática

Site 100% estático (HTML, CSS e JS puros, sem backend) para demonstrar a comanda digital: iPhone com o cartão na Apple Wallet à esquerda e o controle do garçom à direita. **Todos os pagamentos são simulados.**

> **Demonstração — pagamentos simulados.** Não há cobrança real, login, banco de dados, autenticação ou coleta de dados pessoais. A página tem `meta robots noindex` e não deve ser publicada sem revisão.

## Rodar localmente

```bash
cd demo
python3 -m http.server 8080
# abra http://localhost:8080
```

Abrir o `index.html` diretamente pelo sistema de arquivos não carrega o `menu.json` por causa da política do navegador; use um servidor estático ou o GitHub Pages.

## O que a demo faz

- **Celular (maquete ilustrativa)**: tela sem botões; mostra apenas o cartão Apple Wallet `storeCard` (número, total, itens e status `EM ABERTO`/`PAGO`), o comprovante quando aberto e as notificações. A Carteira é só carteira: não faz pedidos.
- **Controles da demonstração (fora do iPhone desenhado)**: **Criar comanda** (nome fictício, sem telefone), **Ver comprovante** / **Voltar ao cartão** (após pagar, com relógio em movimento) e **Ver simulação**.
- **Simulação guiada no iPhone**: onze cenas com roteiro fixo usando nomes e preços exatos do cardápio — cliente chega, adiciona o passe à Carteira, o garçom lança **1× BD Frango (R$ 34,00)** e **4× Caipirinha (R$ 22,00 cada)** com notificações (as cenas de lançamento deixam claro que quem lança os pedidos é o garçom), cliente confere o consumo, **CHECKOUT** no totem (QR lido, itens, quantidades, subtotais e total de **R$ 122,00**, Pix escolhido, QR Pix ilustrativo e falso, processando, aprovado), notificação **“Pagamento confirmado — comanda paga, está tudo certo”** na tela bloqueada, cartão **PAGO** na Wallet com data, hora, total e código de verificação e, por fim, atendente confere na saída. Sem couvert ou taxas inventadas. Tem **Voltar**, **Reproduzir/Pausar**, **Avançar**, indicador de cenas e legenda curta; no celular (`≤480px`) ocupa a tela inteira. A simulação é só ilustração — não é o app da Apple e não lê nem altera a comanda do modo livre.
- **Notificações no modo livre**: cada lançamento, cancelamento ou pagamento mostra um banner desenhado no iPhone com o total animado.
- **Controle do garçom**: comanda ativa com itens, cancelamento com motivo (o item fica no histórico), pagamento simulado no totem por **Pix** ou **Cartão**, cardápio real por categoria com busca (itens sem preço desabilitados), **Fechamento do dia** simulado e **Reiniciar demonstração**.
- Estado em memória e `localStorage` (`blackdog-demo-state-v1`); **Reiniciar demonstração** volta à comanda 042 de exemplo.

## Arquivos e recursos

- `index.html`, `styles.css`, `app.js`: a demo; nenhum dado de usuário é inserido via `innerHTML` (texto sempre por `textContent`).
- `menu.json`: cardápio real usado na demonstração (categorias, itens e preços em centavos).
- Recursos externos permitidos: fontes Google Fonts (Fraunces e Inter) e imagens do domínio `blackdogpub.com.br` (logo e fotos). O `menu.json` é servido do próprio site.

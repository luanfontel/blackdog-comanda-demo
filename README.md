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

- **Celular (maquete ilustrativa)**: cartão Apple Wallet `storeCard` que atualiza ao vivo com número, total, itens e status `EM ABERTO`/`PAGO`; botões **Criar comanda** (nome fictício, sem telefone) e **Ver comprovante** (após pagar, com relógio em movimento).
- **Controle do garçom**: comanda ativa com itens, cancelamento com motivo (o item fica no histórico), pagamento simulado no totem por **Pix** ou **Cartão**, cardápio real por categoria com busca (itens sem preço desabilitados), **Fechamento do dia** simulado e **Reiniciar demonstração**.
- Estado em memória e `localStorage` (`blackdog-demo-state-v1`); **Reiniciar demonstração** volta à comanda 042 de exemplo.

## Arquivos e recursos

- `index.html`, `styles.css`, `app.js`: a demo; nenhum dado de usuário é inserido via `innerHTML` (texto sempre por `textContent`).
- `menu.json`: cardápio real usado na demonstração (categorias, itens e preços em centavos).
- Recursos externos permitidos: fontes Google Fonts (Fraunces e Inter) e imagens do domínio `blackdogpub.com.br` (logo e fotos). O `menu.json` é servido do próprio site.

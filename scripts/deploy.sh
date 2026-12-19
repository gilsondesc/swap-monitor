#!/usr/bin/env bash
# ============================================================
# scripts/deploy.sh — Script de Deploy Manual para VPS Linux
# ============================================================
# Atua EXCLUSIVAMENTE em /root/swap-monitor.
# NUNCA altera ou reinicia o projeto Gerenciador (/root/automacao).
# ============================================================

set -euo pipefail

TARGET_DIR="/root/swap-monitor"

# Validação estrita de diretório para evitar acidentes
CURRENT_DIR="$(pwd)"
if [ "$CURRENT_DIR" != "$TARGET_DIR" ]; then
  echo "[DEPLOY ERROR] O script deve ser executado exclusivamente em $TARGET_DIR"
  echo "[DEPLOY ERROR] Diretório atual: $CURRENT_DIR"
  exit 1
fi

# Carregar NVM e ativar Node 22 (conforme .nvmrc) sem alterar o Node global da VPS
export NVM_DIR="$HOME/.nvm"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  if [ -f .nvmrc ]; then
    nvm use || nvm use 22
  else
    nvm use 22
  fi
fi

echo "============================================================"
echo "    Iniciando Deploy do Swap Monitor — /root/swap-monitor"
echo "    Node ativo: $(node -v) | npm: $(npm -v)"
echo "============================================================"

# Salvar commit atual para rollback automático em caso de falha
BACKUP_COMMIT="$(git rev-parse HEAD)"

rollback() {
  echo "[DEPLOY ERROR] Falha detectada! Executando rollback para $BACKUP_COMMIT..."
  git reset --hard "$BACKUP_COMMIT"
  npm ci
  npm run build
  if pm2 describe swap-monitor >/dev/null 2>&1; then
    pm2 reload swap-monitor --update-env
  else
    pm2 start ecosystem.config.js
  fi
  echo "[DEPLOY ROLLBACK] Swap Monitor restaurado para versão anterior."
  exit 1
}

trap 'rollback' ERR

# 1. Atualizar código via Git (funciona mesmo em detached HEAD)
echo "[1/5] Atualizando código do repositório (origin/main)..."
git fetch origin main
git reset --hard origin/main

# 2. Instalar dependências completas (necessárias para build com TypeScript)
echo "[2/5] Instalando dependências (npm ci)..."
npm ci

# 3. Compilar aplicação TypeScript e copiar assets do dashboard
echo "[3/5] Executando build de produção..."
npm run build

# 4. Recarregar processo no PM2 (apenas swap-monitor)
echo "[4/5] Recarregando swap-monitor no PM2..."
if pm2 describe swap-monitor >/dev/null 2>&1; then
  pm2 reload swap-monitor --update-env
else
  pm2 start ecosystem.config.js
fi

# 5. Verificação de integridade via Health Check
echo "[5/5] Validando health check..."
PORT_VAL="3100"
if [ -f .env ]; then
  ENV_PORT=$(grep -E '^PORT=' .env | cut -d '=' -f2 | tr -d ' \r' || true)
  if [ -n "$ENV_PORT" ]; then
    PORT_VAL="$ENV_PORT"
  fi
fi

HEALTH_URL="http://127.0.0.1:${PORT_VAL}/health"
HEALTH_OK=0
if command -v curl >/dev/null 2>&1; then
  for i in 1 2 3 4 5; do
    sleep 2
    HEALTH_RESP=$(curl -s -f "$HEALTH_URL" || echo "failed")
    if echo "$HEALTH_RESP" | grep -q '"status":"ok"'; then
      echo "[DEPLOY SUCCESS] Health check OK em $HEALTH_URL (tentativa $i)!"
      HEALTH_OK=1
      break
    fi
    echo "[DEPLOY WAIT] Aguardando aplicação subir (tentativa $i/5)..."
  done

  if [ "$HEALTH_OK" -ne 1 ]; then
    echo "[DEPLOY ERROR] Health check falhou em $HEALTH_URL!"
    exit 1
  fi
fi

trap - ERR

echo "============================================================"
echo "    Deploy do Swap Monitor concluído com sucesso!"
echo "============================================================"

#!/usr/bin/env bash
set -eo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if [[ $(node --version 2>/dev/null || true) != v24.* ]]; then
  nvm_default_dir="${XDG_CONFIG_HOME:+$XDG_CONFIG_HOME/nvm}"
  nvm_script="${NVM_DIR:-${nvm_default_dir:-$HOME/.nvm}}/nvm.sh"
  if [[ ! -s $nvm_script ]]; then
    echo "Node.js 24 gerekli. Node.js 24'ü veya nvm'yi kurup tekrar çalıştırın." >&2
    exit 1
  fi
  source "$nvm_script" --no-use
  nvm use --silent 2>/dev/null || nvm install
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose gerekli. Docker ve Compose eklentisini kurup tekrar çalıştırın." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker'a erişilemedi. Docker'ı başlatıp tekrar çalıştırın." >&2
  exit 1
fi

build_plugin() (
  cd -- "$1"
  printf '\n%s derleniyor…\n' "$1"
  if [[ ! -x node_modules/.bin/webpack ]]; then
    npm ci
  fi
  npm run build
)

build_plugin sen0415-quota-datasource
build_plugin sen0415-quota-panel
docker compose -f sen0415-quota-panel/docker-compose.yaml up -d

printf '\nGrafana panosu %s\n' 'http://localhost:3000/d/ai-kota-monitoru'
echo "Kota servisini durdurmak için Ctrl+C kullanın."
cd -- quota-service
exec node --disable-warning=ExperimentalWarning src/server.js

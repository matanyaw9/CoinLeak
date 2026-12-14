#!/usr/bin/env bash
# CoinLeak for Mac (spec 60): gets the code, builds it on this Mac and puts
# CoinLeak.app in ~/Applications. Building here means macOS does not block it,
# as it blocks a downloaded app with no paid certificate. No sudo, and nothing
# is written outside your home folder.
#
#   bash install-mac.sh             install, or update to the newest version
#   bash install-mac.sh uninstall   remove CoinLeak
set -euo pipefail

REPO="${COINLEAK_REPO:-https://github.com/matanyaw9/CoinLeak.git}"
BRANCH="${COINLEAK_BRANCH:-main}"
SOURCE_DIR="${COINLEAK_SOURCE_DIR:-$HOME/Library/Caches/CoinLeak/source}"
# Says that this script made SOURCE_DIR: it only ever resets or deletes a folder with it.
MARKER="$SOURCE_DIR/.git/coinleak-install"
APP="$HOME/Applications/CoinLeak.app"
APP_ID="app.coinleak.desktop"
DATA_DIR="$HOME/Library/Application Support/coinleak"
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
# Run from a saved file, or piped into bash (then stdin is the script itself)?
FROM_FILE=""
if [ -f "$0" ]; then FROM_FILE=yes; fi

say() { printf '%s\n' "$*"; }
stop() { printf 'CoinLeak: %s\n' "$*" >&2; exit 1; }

node_is_new_enough() {
  command -v node >/dev/null && command -v npm >/dev/null &&
    node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)'
}

check_not_running() {
  if pgrep -x -U "$(id -u)" CoinLeak >/dev/null 2>&1; then
    stop "CoinLeak is open. Quit it, then run this again."
  fi
}

app_is_coinleak() {
  [ "$(plutil -extract CFBundleIdentifier raw -o - "$APP/Contents/Info.plist" 2>/dev/null)" = "$APP_ID" ]
}

check_app_can_be_replaced() {
  if [ -e "$APP" ] && ! app_is_coinleak; then
    stop "$APP is some other app, not CoinLeak. Move or rename it, then run this again."
  fi
}

get_code() {
  say "Getting the CoinLeak code..."
  if [ -e "$MARKER" ]; then
    git -C "$SOURCE_DIR" fetch -q --depth 1 "$REPO" "$BRANCH"
    # This folder is the script's own: any change made in it is thrown away.
    git -C "$SOURCE_DIR" reset -q --hard FETCH_HEAD
    git -C "$SOURCE_DIR" clean -qfd
  else
    if [ -n "$(ls -A "$SOURCE_DIR" 2>/dev/null)" ]; then
      stop "$SOURCE_DIR is not empty and this script did not make it. Move it away, then run this again."
    fi
    mkdir -p "$(dirname "$SOURCE_DIR")"
    git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$SOURCE_DIR"
    touch "$MARKER"
  fi
}

build() {
  cd "$SOURCE_DIR"
  say "Downloading what the build needs (a few minutes)..."
  # engine-strict off: some packages ask for a newer Node only for what the app
  # itself runs, and the app runs on the Node inside Electron, not on yours.
  npm ci --include=dev --engine-strict=false
  npm run setup
  say "Building CoinLeak (a few minutes)..."
  rm -rf release
  COINLEAK_RELEASE=1 npm run dist:mac
}

copy_to_applications() {
  # electron-builder names the folder after the chip: mac-arm64, or mac for Intel.
  local built="$SOURCE_DIR/release/mac-arm64/CoinLeak.app"
  if [ ! -d "$built" ]; then built="$SOURCE_DIR/release/mac/CoinLeak.app"; fi
  [ -d "$built" ] || stop "the build did not make CoinLeak.app."
  # Again: the build takes minutes, and CoinLeak may have been opened meanwhile.
  check_not_running
  check_app_can_be_replaced
  say "Copying CoinLeak to your Applications folder..."
  mkdir -p "$HOME/Applications"
  rm -rf "$APP"
  ditto "$built" "$APP"
  # So Spotlight does not find a second CoinLeak.
  rm -rf "$SOURCE_DIR/release"
  # So Spotlight and double-clicking a .coinleak file find it.
  "$LSREGISTER" -f "$APP" >/dev/null 2>&1 || true
}

install() {
  say "Checking this Mac..."
  # The oldest macOS the Electron inside CoinLeak runs on.
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] || stop "CoinLeak needs macOS 13 or newer."
  git --version >/dev/null 2>&1 || stop "git is missing. Run \`xcode-select --install\`, then run this again."
  node_is_new_enough || stop "Node 22.13 or newer is needed. Install Node LTS from nodejs.org, then run this again."
  check_not_running
  check_app_can_be_replaced
  get_code
  build
  copy_to_applications
  say "CoinLeak is installed. Open it from Spotlight or your Applications folder. To update, run the same command again."
  say "CoinLeak for Mac is a beta. If something looks wrong, please tell us: https://github.com/matanyaw9/CoinLeak/issues"
}

delete_data_if_asked() {
  [ -d "$DATA_DIR" ] || return 0
  if [ -n "$(find "$DATA_DIR" -iname '*.coinleak' 2>/dev/null)" ]; then
    say "Kept $DATA_DIR: it has .coinleak files in it, which this script never deletes."
    return 0
  fi
  if grep -qs '"dirty":true' "$DATA_DIR"/data/working/*.json; then
    say "Careful: some changes never reached their .coinleak file, and are only in this folder."
  fi
  printf '%s ' "Also delete CoinLeak's data folder (settings, working copies, logs), $DATA_DIR? [y/N]"
  local answer=""
  # No terminal to ask on means no.
  if [ -n "$FROM_FILE" ]; then
    read -r answer || true
  else
    read -r answer 2>/dev/null </dev/tty || true
  fi
  case "$answer" in
    y | Y | yes | Yes)
      rm -rf "$DATA_DIR"
      say "Deleted the data folder."
      ;;
    *) say "Kept the data folder." ;;
  esac
}

uninstall() {
  check_not_running
  if [ -e "$APP" ]; then
    if app_is_coinleak; then
      say "Removing $APP..."
      "$LSREGISTER" -u "$APP" >/dev/null 2>&1 || true
      rm -rf "$APP"
    else
      say "Left $APP alone: it is some other app, not CoinLeak."
    fi
  fi
  if [ -e "$MARKER" ]; then
    say "Removing the downloaded code..."
    rm -rf "$SOURCE_DIR"
    rmdir "$HOME/Library/Caches/CoinLeak" 2>/dev/null || true
  fi
  delete_data_if_asked
  say "CoinLeak is removed. Your .coinleak files stay where you saved them."
}

main() {
  [ "$(uname -s)" = "Darwin" ] || stop "this script is for a Mac only."
  case "$SOURCE_DIR" in
    *..*) stop "COINLEAK_SOURCE_DIR must not contain '..'." ;;
    "$HOME"/?*) ;;
    *) stop "COINLEAK_SOURCE_DIR must be inside your home folder." ;;
  esac
  case "${1:-install}" in
    install) install ;;
    uninstall) uninstall ;;
    *) stop "unknown word '$1'. Use: bash install-mac.sh [uninstall]" ;;
  esac
}

# One line, at the end: a half-downloaded script does nothing.
main "$@"; exit

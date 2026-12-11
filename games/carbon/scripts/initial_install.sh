#!/bin/bash
# Initial install script with optional DepotDownloader method
# Server Files: /mnt/server

set -euo pipefail

SRCDS_APPID=258550

# Resolve download method (supports both DOWNLOAD_METHOD and download_method)
DOWNLOAD_METHOD="${DOWNLOAD_METHOD:-${download_method:-SteamCMD}}"
METHOD_LC="$(echo "${DOWNLOAD_METHOD}" | tr '[:upper:]' '[:lower:]')"

# Older eggs encode the branch in FRAMEWORK. Preserve it when VERSION is blank
# or the updated egg supplied its default of public.
BRANCH="public"
_ver=$(printf '%s' "${VERSION:-}" | tr '[:upper:]' '[:lower:]')
_framework=$(printf '%s' "${FRAMEWORK:-}" | tr '[:upper:]' '[:lower:]')
if [[ -z "$_ver" || ( "$_ver" == public && ( "$_framework" == carbon-* || "$_framework" == oxide-* ) ) ]]; then
  case "-$_framework-" in
    *-aux2-*|*-aux02-*|*-aux-2-*) BRANCH="aux02" ;;
    *-aux3-*|*-aux03-*|*-aux-3-*) BRANCH="aux03" ;;
    *-aux-*|*-aux1-*|*-aux01-*|*-aux-1-*) BRANCH="aux01-staging" ;;
    *-staging-*) BRANCH="staging" ;;
  esac
else
  case "$_ver" in
    release|*public*) BRANCH="public" ;;
    staging) BRANCH="staging" ;;
    new-engine) BRANCH="new-engine" ;;
    aux|aux01-staging|aux01|aux-1|aux1|aux01*) BRANCH="aux01-staging" ;;
    aux02|aux-2|aux2|aux02*) BRANCH="aux02" ;;
    aux03|aux-3|aux3|aux03*) BRANCH="aux03" ;;
  esac
fi

## just in case someone removed the defaults.
if [ "${STEAM_USER:-}" == "" ]; then
    echo -e "steam user is not set."
    echo -e "Using anonymous user."
    STEAM_USER=anonymous
    STEAM_PASS=""
    STEAM_AUTH=""
else
    echo -e "user set to ${STEAM_USER}"
fi

# Ensure unzip exists (needed for DepotDownloader)
if ! command -v unzip >/dev/null 2>&1; then
  echo "Installing unzip..."
  apt-get update && apt-get install -y unzip
fi

install_depotdownloader() {
  local dd_dir="/mnt/server/DepotDownloader"
  local zip="/tmp/DepotDownloader.zip"
  # Pinned release; override with DEPOTDOWNLOADER_URL if needed
  local url="${DEPOTDOWNLOADER_URL:-https://github.com/SteamRE/DepotDownloader/releases/download/DepotDownloader_3.4.0/DepotDownloader-linux-x64.zip}"

  if [ -x "${dd_dir}/DepotDownloader" ]; then
    echo "DepotDownloader already installed."
    return 0
  fi

  echo "Downloading DepotDownloader..."
  mkdir -p "${dd_dir}"
  curl -sSL -o "${zip}" "${url}"
  unzip -o "${zip}" -d "${dd_dir}"
  chmod +x "${dd_dir}/DepotDownloader" || true
  rm -f "${zip}"
}

## download and install steamcmd (for libs and/or SteamCMD method)
cd /tmp
mkdir -p /mnt/server/steamcmd
curl -sSL -o steamcmd.tar.gz https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz
tar -xzvf steamcmd.tar.gz -C /mnt/server/steamcmd
mkdir -p /mnt/server/steamapps # Fix steamcmd disk write error when this folder is missing
cd /mnt/server/steamcmd

# SteamCMD fails otherwise for some reason, even running as root.
# This is changed at the end of the install process anyways.
chown -R root:root /mnt
export HOME=/mnt/server

# If DepotDownloader method selected, install and use it for server files
if [ "${METHOD_LC}" = "depotdownloader" ] || [ "${METHOD_LC}" = "dd" ]; then
  echo "Using DepotDownloader to download server files (anonymous)..."
  # The SteamCMD bootstrap archive does not contain the Steam client libraries.
  # Initialize it on a fresh install even when DepotDownloader downloads the game.
  if [[ ! -s linux32/steamclient.so || ! -s linux64/steamclient.so ]]; then
    ./steamcmd.sh +quit
  fi
  install_depotdownloader
  /mnt/server/DepotDownloader/DepotDownloader -app "${SRCDS_APPID}" -dir /mnt/server -branch "${BRANCH}" -validate
else
  echo "Using SteamCMD to download server files (anonymous/default)..."
  read -r -a extra_flags <<< "${EXTRA_FLAGS:-}"
  branch_flags=(-beta "${BRANCH}")
  for index in "${!extra_flags[@]}"; do
    if [ "${extra_flags[index]:-}" = "-beta" ]; then
      if [ -z "${VERSION:-}" ]; then
        # Retain explicit SteamCMD branch flags on legacy eggs.
        branch_flags=()
      else
        unset 'extra_flags[index]' 'extra_flags[index + 1]'
      fi
    fi
  done
  ./steamcmd.sh +force_install_dir /mnt/server +login ${STEAM_USER} ${STEAM_PASS:-} ${STEAM_AUTH:-} \
    +app_update "${SRCDS_APPID}" "${branch_flags[@]}" "${extra_flags[@]}" validate +quit
fi

## set up 32 bit libraries
mkdir -p /mnt/server/.steam/sdk32
cp -v linux32/steamclient.so ../.steam/sdk32/steamclient.so

## set up 64 bit libraries
mkdir -p /mnt/server/.steam/sdk64
cp -v linux64/steamclient.so ../.steam/sdk64/steamclient.so

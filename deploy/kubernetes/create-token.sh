#!/bin/sh
# Creates the access token Secret used by nodeport.yaml and ingress.yaml, and prints the token.
#
#   sh create-token.sh                 create it in the current namespace
#   sh create-token.sh -n tools        in another namespace
#   sh create-token.sh --show          print the existing token
#   sh create-token.sh --rotate        replace it and restart the editor
#   TOKEN=my_own_value sh create-token.sh   use your own value (16+ of A-Z a-z 0-9 . _ ~ -)
set -eu

SECRET=containereditor-token
DEPLOYMENT=containereditor
namespace=
mode=create

usage() {
  sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    -n | --namespace)
      [ $# -ge 2 ] || { echo "error: $1 needs a namespace" >&2; exit 2; }
      namespace=$2
      shift
      ;;
    --show) mode=show ;;
    --rotate) mode=rotate ;;
    -h | --help) usage; exit 0 ;;
    *) echo "error: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

command -v kubectl > /dev/null 2>&1 || { echo "error: kubectl was not found" >&2; exit 1; }

kube() {
  if [ -n "$namespace" ]; then kubectl --namespace "$namespace" "$@"; else kubectl "$@"; fi
}

show() {
  kube get secret "$SECRET" -o 'jsonpath={.data.token}' | base64 -d
  echo
}

if [ "$mode" = show ]; then
  show
  exit 0
fi

# Distinguish "not there" from "cannot ask the cluster".
existing=$(kube get secret "$SECRET" --ignore-not-found -o name)
if [ -n "$existing" ] && [ "$mode" = create ]; then
  echo "error: Secret $SECRET already exists. Use --show to read it or --rotate to replace it." >&2
  exit 1
fi

token=${TOKEN:-}
if [ -z "$token" ]; then
  token=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
fi
case "$token" in
  *[!A-Za-z0-9._~-]*) echo "error: the token may use only A-Z a-z 0-9 . _ ~ -" >&2; exit 2 ;;
esac
[ "${#token}" -ge 16 ] || { echo "error: the token needs at least 16 characters" >&2; exit 2; }

if [ -n "$existing" ]; then
  kube delete secret "$SECRET" > /dev/null
fi
# Passed on standard input so that it does not show up in the process list.
printf '%s' "$token" | kube create secret generic "$SECRET" --from-file=token=/dev/stdin > /dev/null

if [ "$mode" = rotate ] && [ -n "$(kube get deployment "$DEPLOYMENT" --ignore-not-found -o name)" ]; then
  kube rollout restart "deployment/$DEPLOYMENT" > /dev/null
  echo "The editor is restarting with the new token."
fi

echo "Secret $SECRET is ready. Token:"
echo "$token"
echo
echo "Open once:  http://<node IP>:30417/?access=$token     (nodeport.yaml)"
echo "        or  https://<your host>/?access=$token        (ingress.yaml)"

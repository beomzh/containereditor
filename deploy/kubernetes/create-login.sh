#!/bin/sh
# Creates the sign-in Secret (user name and password) used by nodeport.yaml and ingress.yaml.
#
#   sh create-login.sh                 create it; a random password is printed
#   sh create-login.sh -n tools        in another namespace
#   sh create-login.sh --show          print the existing user name and password
#   sh create-login.sh --rotate        replace the password and restart the editor
#   LOGIN_USER=me LOGIN_PASSWORD='my own password' sh create-login.sh   use your own (8+ characters)
set -eu

SECRET=containereditor-login
DEPLOYMENT=containereditor
namespace=
mode=create

usage() {
  sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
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

field() {
  kube get secret "$SECRET" -o "jsonpath={.data.$1}" | base64 -d
}

if [ "$mode" = show ]; then
  echo "User:     $(field username)"
  echo "Password: $(field password)"
  exit 0
fi

# Distinguish "not there" from "cannot ask the cluster".
existing=$(kube get secret "$SECRET" --ignore-not-found -o name)
if [ -n "$existing" ] && [ "$mode" = create ]; then
  echo "error: Secret $SECRET already exists. Use --show to read it or --rotate to replace it." >&2
  exit 1
fi

user=${LOGIN_USER:-}
if [ -z "$user" ]; then
  if [ -n "$existing" ]; then user=$(field username); else user=admin; fi
fi
case "$user" in
  *:*) echo "error: the user name must not contain \":\"" >&2; exit 2 ;;
esac
password=${LOGIN_PASSWORD:-}
if [ -z "$password" ]; then
  password=$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')
fi
[ "${#password}" -ge 8 ] || { echo "error: the password needs at least 8 characters" >&2; exit 2; }

if [ -n "$existing" ]; then
  kube delete secret "$SECRET" > /dev/null
fi
# The password goes through standard input so that it does not show up in the process list.
printf '%s' "$password" | kube create secret generic "$SECRET" --from-literal=username="$user" --from-file=password=/dev/stdin > /dev/null

if [ "$mode" = rotate ] && [ -n "$(kube get deployment "$DEPLOYMENT" --ignore-not-found -o name)" ]; then
  kube rollout restart "deployment/$DEPLOYMENT" > /dev/null
  echo "The editor is restarting with the new password."
fi

echo "Secret $SECRET is ready."
echo "User:     $user"
echo "Password: $password"
echo
echo "Open:  http://<node IP>:30417/     (nodeport.yaml)"
echo "  or   https://<your host>/        (ingress.yaml)"

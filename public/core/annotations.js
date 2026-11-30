// Well-known annotations: example values and, where a wrong value is silently ignored, the format.

const BOOL = { values: ['true', 'false'], pattern: /^(true|false)$/, hint: 'a.bool' };
// HAProxy time: a number with a unit. Without one it means milliseconds.
const HAPROXY_TIME = { values: ['5s', '30s', '60s', '5m', '1h'], pattern: /^\d+(us|ms|s|m|h|d)?$/, unit: /(us|ms|s|m|h|d)$/, hint: 'a.haproxyTime' };
const SIZE = { values: ['1m', '10m', '100m', '1g', '0'], pattern: /^\d+[kKmMgG]?$/, hint: 'a.size' };
const SECONDS = { values: ['60', '300', '3600'], pattern: /^\d+$/, hint: 'a.seconds' };
const CIDRS = { values: ['10.0.0.0/8', '192.168.0.0/16', '10.1.2.3'], hint: 'a.cidrs' };

export const ANNOTATIONS = {
  'kubernetes.io/description': {},
  'kubernetes.io/change-cause': { values: ['update image', 'change configuration'] },
  'prometheus.io/scrape': BOOL,
  'prometheus.io/port': { values: ['8080', '9090', '9100'], pattern: /^\d{1,5}$/, hint: 'a.port' },
  'prometheus.io/path': { values: ['/metrics', '/actuator/prometheus'] },
  'haproxy.router.openshift.io/timeout': HAPROXY_TIME,
  'haproxy.router.openshift.io/timeout-tunnel': HAPROXY_TIME,
  'haproxy.router.openshift.io/balance': { values: ['roundrobin', 'leastconn', 'source', 'random'], pattern: /^(roundrobin|leastconn|source|random)$/ },
  'haproxy.router.openshift.io/disable_cookies': BOOL,
  'haproxy.router.openshift.io/ip_whitelist': CIDRS,
  'haproxy.router.openshift.io/ip_allowlist': CIDRS,
  'haproxy.router.openshift.io/rewrite-target': { values: ['/', '/api'] },
  'haproxy.router.openshift.io/hsts_header': { values: ['max-age=31536000;includeSubDomains;preload', 'max-age=31536000'] },
  'haproxy.router.openshift.io/pod-concurrent-connections': { values: ['100', '1000'], pattern: /^\d+$/ },
  'router.openshift.io/cookie_name': { values: ['sticky'] },
  'nginx.ingress.kubernetes.io/rewrite-target': { values: ['/', '/$1', '/$2'] },
  'nginx.ingress.kubernetes.io/ssl-redirect': BOOL,
  'nginx.ingress.kubernetes.io/backend-protocol': { values: ['HTTP', 'HTTPS', 'GRPC', 'GRPCS', 'AJP', 'FCGI'] },
  'nginx.ingress.kubernetes.io/proxy-body-size': SIZE,
  // nginx ingress takes plain seconds here, unlike HAProxy.
  'nginx.ingress.kubernetes.io/proxy-read-timeout': SECONDS,
  'nginx.ingress.kubernetes.io/proxy-send-timeout': SECONDS,
  'nginx.ingress.kubernetes.io/proxy-connect-timeout': { ...SECONDS, values: ['5', '30', '60'] },
  'nginx.ingress.kubernetes.io/whitelist-source-range': CIDRS,
  'cert-manager.io/cluster-issuer': { values: ['letsencrypt-prod', 'letsencrypt-staging'] },
  'openshift.io/display-name': {},
  'openshift.io/description': {},
  'argocd.argoproj.io/sync-wave': { values: ['-1', '0', '1', '5'], pattern: /^-?\d+$/ },
  'kubernetes.io/service-account.name': { values: ['default'] },
  'storageclass.kubernetes.io/is-default-class': BOOL,
};
export const ANNOTATION_KEYS = Object.keys(ANNOTATIONS);

/** 'invalid', 'no-unit' or null for a value of a known annotation. */
export function checkAnnotation(key, value) {
  const rule = Object.hasOwn(ANNOTATIONS, key) ? ANNOTATIONS[key] : null;
  if (!rule?.pattern) return null;
  if (!rule.pattern.test(value)) return 'invalid';
  if (rule.unit && !rule.unit.test(value)) return 'no-unit';
  return null;
}

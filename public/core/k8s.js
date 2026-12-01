// Kubernetes / OpenShift YAML: parsing, checks, form model and comment-preserving edits.
// Runs in the browser and in node. The yaml library is injected through createK8s().

import { ANNOTATION_KEYS, checkAnnotation, isKindSpecificLabel } from './annotations.js';
import { LocalizedError, translate, normalizeLang, LANGUAGES } from './i18n.js';
import { K8S_MESSAGES } from './k8s-i18n.js';
import { parseImageRef } from './imageref.js';
import { RBAC_GROUP, VERBS, SPECIAL_VERBS, DEFAULT_CLUSTER_ROLES, resourcesFor, groupOf, isClusterResource, rulesFor, covers, missingRules } from './rbac.js';

export { ANNOTATION_KEYS };

export const KINDS = ['Deployment', 'StatefulSet', 'DaemonSet', 'Job', 'CronJob', 'Service', 'ConfigMap', 'Secret', 'Ingress', 'Route', 'PersistentVolumeClaim', 'PersistentVolume', 'ServiceAccount', 'Role', 'ClusterRole', 'RoleBinding', 'ClusterRoleBinding', 'Namespace', 'HorizontalPodAutoscaler', 'NetworkPolicy', 'PodDisruptionBudget', 'ResourceQuota', 'LimitRange'];

const RBAC_KINDS = ['Role', 'ClusterRole', 'RoleBinding', 'ClusterRoleBinding'];
const BINDING_KINDS = ['RoleBinding', 'ClusterRoleBinding'];
// GPU resources offered in the form; device plugins of the vendors provide them.
export const GPU_RESOURCES = ['nvidia.com/gpu', 'amd.com/gpu', 'gpu.intel.com/i915', 'gpu.intel.com/xe'];
const GPU_KEY = /\/gpu$|^gpu\.intel\.com\/|^nvidia\.com\/mig-/;
// Built-in ClusterRoles every cluster has: administrator, developer, viewer.
const ACCESS_LEVELS = ['admin', 'edit', 'view'];
const SCALE_TARGETS = ['Deployment', 'StatefulSet'];
const POLICY_TYPES = ['Ingress', 'Egress'];
const LIMIT_TYPES = ['Container', 'Pod', 'PersistentVolumeClaim'];
const NET_PEERS = ['pods', 'namespace', 'cidr', 'dns', 'any'];
const QUOTA_NAMES = ['requests.cpu', 'requests.memory', 'limits.cpu', 'limits.memory', 'pods', 'services', 'secrets', 'configmaps', 'persistentvolumeclaims', 'requests.storage', 'services.loadbalancers', 'services.nodeports'];
// Kinds that point at a workload and are connected to the one in the file when added.
const WORKLOAD_FOLLOWERS = ['HorizontalPodAutoscaler', 'NetworkPolicy', 'PodDisruptionBudget'];
const EFFECTS = ['NoSchedule', 'PreferNoSchedule', 'NoExecute'];

const API_VERSIONS = {
  HorizontalPodAutoscaler: 'autoscaling/v2', NetworkPolicy: 'networking.k8s.io/v1', PodDisruptionBudget: 'policy/v1', ResourceQuota: 'v1', LimitRange: 'v1',
  Role: `${RBAC_GROUP}/v1`, ClusterRole: `${RBAC_GROUP}/v1`, RoleBinding: `${RBAC_GROUP}/v1`, ClusterRoleBinding: `${RBAC_GROUP}/v1`, DaemonSet: 'apps/v1',
  Deployment: 'apps/v1', StatefulSet: 'apps/v1', Job: 'batch/v1', CronJob: 'batch/v1', Service: 'v1',
  ConfigMap: 'v1', Secret: 'v1', Ingress: 'networking.k8s.io/v1', Route: 'route.openshift.io/v1', PersistentVolumeClaim: 'v1', PersistentVolume: 'v1', ServiceAccount: 'v1', Namespace: 'v1',
};
const POD_PATHS = {
  Deployment: ['spec', 'template'],
  StatefulSet: ['spec', 'template'],
  DaemonSet: ['spec', 'template'],
  Job: ['spec', 'template'],
  CronJob: ['spec', 'jobTemplate', 'spec', 'template'],
};

// Limits that keep hostile input (huge files, alias bombs) from hanging the page.
const MAX_LENGTH = 512 * 1024;
const MAX_DOCS = 200;
const MAX_ALIASES = 100;
const MAX_DIAGNOSTICS_PER_DOC = 100;

const SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
const DNS_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const SERVICE_NAME = /^[a-z]([-a-z0-9]*[a-z0-9])?$/;
const DATA_KEY = /^[-._a-zA-Z0-9]+$/;
const ACCESS_MODES = ['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOncePod'];
const RECLAIM_POLICIES = ['Retain', 'Delete', 'Recycle'];
// Where a PersistentVolume keeps its data; exactly one is allowed.
const VOLUME_SOURCES = ['nfs', 'hostPath', 'local', 'csi', 'iscsi', 'fc', 'cephfs', 'rbd', 'awsElasticBlockStore', 'azureDisk', 'azureFile', 'gcePersistentDisk', 'vsphereVolume'];
// Built-in Secret types and the keys each one requires ("a|b" means at least one of them).
export const SECRET_TYPES = {
  Opaque: [],
  'kubernetes.io/tls': ['tls.crt', 'tls.key'],
  'kubernetes.io/dockerconfigjson': ['.dockerconfigjson'],
  'kubernetes.io/dockercfg': ['.dockercfg'],
  'kubernetes.io/basic-auth': ['username|password'],
  'kubernetes.io/ssh-auth': ['ssh-privatekey'],
  'kubernetes.io/service-account-token': [],
  'bootstrap.kubernetes.io/token': ['token-id', 'token-secret'],
};
export const LABEL_NAMES = [
  'app', 'app.kubernetes.io/name', 'app.kubernetes.io/instance', 'app.kubernetes.io/version', 'app.kubernetes.io/component',
  'app.kubernetes.io/part-of', 'app.kubernetes.io/managed-by', 'app.openshift.io/runtime', 'environment', 'tier', 'version', 'team', 'pod-security.kubernetes.io/enforce',
];
const LABEL_VALUE = /^(|[A-Za-z0-9]([-A-Za-z0-9_.]{0,61}[A-Za-z0-9])?)$/;
// What a new PersistentVolume source starts with.
const SOURCE_TEMPLATES = {
  nfs: { server: 'nfs.example.com', path: '/exports/data' },
  hostPath: { path: '/mnt/data', type: 'DirectoryOrCreate' },
  local: { path: '/mnt/disks/disk1' },
  csi: { driver: 'csi.example.com', volumeHandle: 'volume-1' },
  iscsi: { targetPortal: '10.0.0.1:3260', iqn: 'iqn.2001-04.com.example:storage', lun: 0, fsType: 'ext4' },
  fc: { targetWWNs: ['50060e801049cfd1'], lun: 0, fsType: 'ext4' },
};
// local volumes must say which node holds the disk.
const LOCAL_AFFINITY = { required: { nodeSelectorTerms: [{ matchExpressions: [{ key: 'kubernetes.io/hostname', operator: 'In', values: ['node-1'] }] }] } };
// What a new Secret type starts with. Values equal to one of these are placeholders and may be replaced.
const SECRET_PLACEHOLDERS = {
  'kubernetes.io/tls': { 'tls.crt': 'REPLACE_WITH_CERTIFICATE', 'tls.key': 'REPLACE_WITH_PRIVATE_KEY' },
  'kubernetes.io/dockerconfigjson': { '.dockerconfigjson': '{"auths":{}}' },
  'kubernetes.io/dockercfg': { '.dockercfg': '{}' },
  'kubernetes.io/basic-auth': { username: 'app', password: 'change-me' },
  'kubernetes.io/ssh-auth': { 'ssh-privatekey': 'REPLACE_WITH_SSH_KEY' },
  'bootstrap.kubernetes.io/token': { 'token-id': 'abcdef', 'token-secret': '0123456789abcdef' },
  Opaque: { username: 'app', password: 'change-me' },
};
const SERVICE_ACCOUNT_ANNOTATION = 'kubernetes.io/service-account.name';
const POD_SECURITY = ['privileged', 'baseline', 'restricted'];
const QUANTITY = /^\+?(\d+(?:\.\d*)?|\.\d+)(m|n|u|k|M|G|T|P|E|Ki|Mi|Gi|Ti|Pi|Ei|[eE][+-]?\d+)?$/;
const SECRET_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|CREDENTIAL)/i;
const NOT_A_SECRET = /([_.-](FILE|PATH|DIR|NAME)|(File|Path))$/i;
const URL_CREDENTIALS = /:\/\/[^/\s:@]{1,200}:[^/\s@]{1,200}@/;
// Plain scalars that YAML 1.1 readers (including kubectl) do not treat as strings.
const AMBIGUOUS = /^(?:|~|null|true|false|yes|no|on|off|y|n|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])*(?:\.[0-9_]*)?(?:[eE][-+]?\d+)?|[-+]?\.[0-9]+|0x[0-9a-f_]+|0o?[0-7_]+|0b[01_]+|[-+]?\.inf|\.nan|\d{4}-\d\d?-\d\d?(?:[Tt ].*)?)$/i;

const NUMBER_KEYS = new Set([
  'minReplicas', 'maxReplicas', 'averageUtilization', 'minAvailable', 'maxUnavailable',
  'replicas', 'containerPort', 'port', 'number', 'targetPort', 'nodePort', 'hostPort', 'backoffLimit', 'runAsUser', 'runAsGroup', 'fsGroup',
  'completions', 'parallelism', 'minReadySeconds', 'tolerationSeconds', 'successfulJobsHistoryLimit', 'failedJobsHistoryLimit', 'activeDeadlineSeconds',
  'ttlSecondsAfterFinished', 'terminationGracePeriodSeconds', 'revisionHistoryLimit', 'startingDeadlineSeconds', 'lun',
]);
const BOOLEAN_KEYS = new Set(['runAsNonRoot', 'privileged', 'allowPrivilegeEscalation', 'readOnlyRootFilesystem', 'automountServiceAccountToken', 'suspend', 'hostNetwork', 'readOnly']);
const STRING_MAPS = new Set(['data', 'stringData', 'binaryData', 'annotations', 'labels', 'matchLabels', 'selector', 'nodeSelector', 'hard']);
// Fields where an empty value means "remove the key".
const OPTIONAL_KEYS = new Set([
  ...NUMBER_KEYS, ...BOOLEAN_KEYS, 'namespace', 'cpu', 'memory', 'storage', 'imagePullPolicy', 'storageClassName', 'ingressClassName',
  'host', 'termination', 'concurrencyPolicy', 'restartPolicy', 'serviceName', 'type', 'command', 'args', 'protocol',
  'volumeName', 'persistentVolumeReclaimPolicy', 'volumeMode', 'fsType', 'timeZone', 'serviceAccountName', 'effect', 'operator',
]);
// Empty parents that are dropped together with their last child.
const PRUNABLE = new Set([
  'env', 'ports', 'resources', 'requests', 'limits', 'securityContext', 'annotations', 'labels', 'data', 'stringData',
  'command', 'args', 'tls', 'port', 'selector', 'rules', 'paths', 'tolerations', 'nodeSelector', 'subjects', 'metrics',
]);

// ---------- small helpers ----------

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const map = (v) => (isMap(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const entries = (v) => Object.entries(map(v));
/** Text of a scalar value, or null for anything else (never calls toString on user objects). */
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null);
const get = (obj, path) => path.reduce((v, key) => (v !== null && typeof v === 'object' && Object.hasOwn(v, key) ? v[key] : undefined), obj);
const clip = (v, n = 80) => {
  const s = str(v) ?? (v === null || v === undefined ? '' : '…');
  return s.length > n ? `${s.slice(0, n)}…` : s;
};
const dotted = (path) => path.reduce((out, key) => (typeof key === 'number' ? `${out}[${key}]` : out ? `${out}.${key}` : String(key)), '');
const isPort = (v) => Number.isInteger(v) && v >= 1 && v <= 65535;
const selectorText = (selector) => entries(selector).map(([k, v]) => `${k}=${clip(v)}`).join(',');

function t(lang, key, params = {}) {
  const entry = Object.hasOwn(K8S_MESSAGES, key) ? K8S_MESSAGES[key] : null;
  if (!entry) return translate(lang, key, params);
  return entry[Object.keys(LANGUAGES).indexOf(normalizeLang(lang))]
    .replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(params, name) ? String(params[name]) : m));
}

function fail(key, params = {}) {
  const error = new LocalizedError(key, params);
  error.message = t('en', key, params);
  throw error;
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** { valid, text } where text is null when the bytes are not UTF-8. */
function decodeBase64(value) {
  const compact = value.replace(/\s+/g, '');
  if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) return { valid: false, text: null };
  try {
    const bytes = Uint8Array.from(atob(compact), (c) => c.charCodeAt(0));
    return { valid: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch (e) {
    return { valid: e instanceof TypeError, text: null };
  }
}

function quantity(value) {
  const m = QUANTITY.exec(str(value) ?? '');
  if (!m) return null;
  const suffix = m[2] ?? '';
  const scale = { '': 1, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60 };
  return Number(m[1]) * (Object.hasOwn(scale, suffix) ? scale[suffix] : 10 ** Number(suffix.slice(1)));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const CRON_FIELDS = [[0, 59], [0, 23], [1, 31], [1, 12, MONTHS, 1], [0, 6, WEEKDAYS, 0]];

function validSchedule(value) {
  const s = value.trim();
  if (s.length > 200) return false;
  if (/^@(yearly|annually|monthly|weekly|daily|midnight|hourly)$/.test(s) || /^@every (\d+(\.\d+)?(ns|us|µs|ms|s|m|h))+$/.test(s)) return true;
  const fields = s.split(/\s+/);
  if (fields.length !== 5) return false;
  return fields.every((field, i) => {
    const [min, max, names, base] = CRON_FIELDS[i];
    const number = (x) => {
      if (/^\d+$/.test(x)) return Number(x);
      const at = names ? names.indexOf(x.toLowerCase()) : -1;
      return at < 0 ? NaN : at + base;
    };
    return field.split(',').every((part) => {
      const m = /^(\*|\?|[0-9A-Za-z]+(?:-[0-9A-Za-z]+)?)(?:\/(\d+))?$/.exec(part);
      if (!m || (m[2] !== undefined && Number(m[2]) === 0)) return false;
      if (m[1] === '*' || m[1] === '?') return true;
      const [from, to = from] = m[1].split('-').map(number);
      return from >= min && to <= max && from <= to;
    });
  });
}

function validName(kind, name) {
  if (RBAC_KINDS.includes(kind)) return name.length <= 253 && !/[/%\s]/.test(name) && name !== '.' && name !== '..';
  if (kind === 'Namespace') return name.length <= 63 && DNS_LABEL.test(name);
  if (kind === 'Service') return name.length <= 63 && SERVICE_NAME.test(name);
  const max = kind === 'CronJob' ? 52 : kind === 'Job' || kind === 'StatefulSet' ? 63 : 253;
  return name.length <= max && SUBDOMAIN.test(name);
}

/** The kind when this editor understands the object, otherwise null (e.g. a Knative "Service"). */
function knownKind(js) {
  const kind = str(map(js).kind);
  if (!KINDS.includes(kind)) return null;
  const apiVersion = str(js.apiVersion) ?? '';
  const group = apiVersion.includes('/') ? apiVersion.split('/')[0] : '';
  const expected = API_VERSIONS[kind].includes('/') ? API_VERSIONS[kind].split('/')[0] : '';
  if (group.includes('.') && group !== expected && !group.endsWith('.k8s.io')) return null;
  return kind;
}

function podInfo(js) {
  const kind = knownKind(js);
  if (!kind || !Object.hasOwn(POD_PATHS, kind)) return null;
  const base = POD_PATHS[kind];
  const template = map(get(js, base));
  return { base, path: [...base, 'spec'], spec: map(template.spec), labels: map(map(template.metadata).labels) };
}

function containersOf(pod) {
  const list = [];
  for (const field of ['initContainers', 'containers']) {
    arr(pod.spec[field]).forEach((c, i) => list.push({ c: map(c), path: [...pod.path, field, i], init: field === 'initContainers' }));
  }
  return list;
}

// ---------- templates ----------

const scalarText = (value) => (AMBIGUOUS.test(value) ? JSON.stringify(value) : value);

function containerTemplate(indent, name, image, extra) {
  const lines = [
    `- name: ${scalarText(name)}`,
    `  image: ${image}`,
    ...extra,
    '  resources:',
    '    requests:',
    '      cpu: 100m',
    '      memory: 128Mi',
    '    limits:',
    '      memory: 256Mi',
    '  securityContext:',
    '    allowPrivilegeEscalation: false',
    '    capabilities:',
    '      drop: ["ALL"]',
  ];
  return lines.map((l) => ' '.repeat(indent) + l).join('\n');
}

function buildTemplate(kind, name) {
  const n = scalarText(name);
  const short = name.replace(/\./g, '-').slice(0, 63).replace(/-+$/, '');
  const head = `apiVersion: ${API_VERSIONS[kind]}\nkind: ${kind}\nmetadata:\n  name: ${n}\n`;
  const label = `app.kubernetes.io/name: ${scalarText(short)}`;
  const web = (indent) => containerTemplate(indent, short, 'nginxinc/nginx-unprivileged:1.27-alpine', [
    '  ports:', '    - name: http', '      containerPort: 8080',
  ]);
  const task = (indent) => containerTemplate(indent, short, 'busybox:1.36', ['  command: ["sh", "-c", "date"]']);
  const workload = (serviceName) => `${head}spec:
${serviceName ? `  serviceName: ${n}\n` : ''}  replicas: 2
  selector:
    matchLabels:
      ${label}
  template:
    metadata:
      labels:
        ${label}
    spec:
      securityContext:
        runAsNonRoot: true
      containers:
${web(8)}
`;
  const jobSpec = (indent) => {
    const body = `template:
  metadata:
    labels:
      ${label}
  spec:
    restartPolicy: Never
    securityContext:
      runAsNonRoot: true
      runAsUser: 65534
    containers:
${task(6)}`;
    return body.split('\n').map((l) => ' '.repeat(indent) + l).join('\n');
  };

  const rbacHead = RBAC_KINDS.includes(kind) ? head : '';
  const rule = '  - apiGroups: [""]\n    resources: ["pods", "pods/log"]\n    verbs: ["get", "list", "watch"]\n';
  // Who and which role are separate from the binding's own name, so they have their own placeholders.
  const binding = (roleKind, roleName, namespaceLine) => `${rbacHead}subjects:\n  - kind: ServiceAccount\n    name: my-account\n${namespaceLine}roleRef:\n  apiGroup: ${RBAC_GROUP}\n  kind: ${roleKind}\n  name: ${roleName}\n`;

  switch (kind) {
    case 'Role':
    case 'ClusterRole': return `${rbacHead}rules:\n${rule}`;
    case 'RoleBinding': return binding('Role', 'my-role', '');
    case 'ClusterRoleBinding': return binding('ClusterRole', 'view', '    namespace: default\n');
    case 'DaemonSet': return `${head}spec:
  selector:
    matchLabels:
      ${label}
  updateStrategy:
    type: RollingUpdate
  template:
    metadata:
      labels:
        ${label}
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 65534
      containers:
${containerTemplate(8, short, 'busybox:1.36', ['  command: ["sh", "-c", "while true; do date; sleep 60; done"]'])}
`;
    case 'Deployment': return workload(false);
    case 'StatefulSet': return workload(true);
    case 'Job': return `${head}spec:\n  backoffLimit: 3\n${jobSpec(2)}\n`;
    case 'CronJob': return `${head}spec:\n  schedule: "0 3 * * *"\n  concurrencyPolicy: Forbid\n  successfulJobsHistoryLimit: 3\n  failedJobsHistoryLimit: 1\n  jobTemplate:\n    spec:\n${jobSpec(6)}\n`;
    case 'Service': return `${head}spec:\n  type: ClusterIP\n  selector:\n    ${label}\n  ports:\n    - name: http\n      port: 80\n      targetPort: 8080\n`;
    case 'ConfigMap': return `${head}data:\n  LOG_LEVEL: info\n`;
    case 'Secret': return `${head}type: Opaque\ndata:\n  username: ${encodeBase64('app')}\n  password: ${encodeBase64('change-me')}\n`;
    case 'Ingress': return `${head}spec:\n  rules:\n    - host: app.example.com\n      http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service:\n                name: ${n}\n                port:\n                  number: 80\n`;
    case 'Route': return `${head}spec:\n  to:\n    kind: Service\n    name: ${n}\n  port:\n    targetPort: 8080\n  tls:\n    termination: edge\n    insecureEdgeTerminationPolicy: Redirect\n`;
    case 'ServiceAccount': return `${head}automountServiceAccountToken: false\n`;
    case 'Namespace': return `apiVersion: v1\nkind: Namespace\nmetadata:\n  name: ${n}\n  labels:\n    pod-security.kubernetes.io/enforce: baseline\n`;
    case 'HorizontalPodAutoscaler': return `${head}spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ${n}
  minReplicas: 2
  maxReplicas: 5
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
`;
    case 'NetworkPolicy': return `${head}spec:
  podSelector:
    matchLabels:
      ${label}
  policyTypes: ["Ingress"]
  ingress:
    - from:
        - podSelector: {}
      ports:
        - protocol: TCP
          port: 8080
`;
    case 'PodDisruptionBudget': return `${head}spec:
  minAvailable: 1
  selector:
    matchLabels:
      ${label}
`;
    case 'ResourceQuota': return `${head}spec:
  hard:
    requests.cpu: "2"
    requests.memory: 4Gi
    limits.memory: 8Gi
    pods: "20"
`;
    case 'LimitRange': return `${head}spec:
  limits:
    - type: Container
      defaultRequest:
        cpu: 100m
        memory: 128Mi
      default:
        memory: 256Mi
      max:
        memory: 1Gi
`;
    case 'PersistentVolume': return `${head}spec:
  capacity:
    storage: 1Gi
  accessModes:
    - ReadWriteOnce
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  nfs:
    server: nfs.example.com
    path: /exports/${short}
`;
    default: return `${head}spec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: 1Gi\n`;
  }
}

function template(kind, { name } = {}) {
  if (!KINDS.includes(kind)) fail('k8s.err.kind', { kind: clip(kind) });
  const actual = name || 'app';
  if (!validName(kind, actual)) fail('k8s.err.name', { kind, name: clip(actual) });
  return buildTemplate(kind, actual);
}

// ---------- factory ----------

export function createK8s(YAML) {
  const PARSE = { uniqueKeys: false, merge: true, prettyErrors: false, logLevel: 'error' };

  // ----- loading -----

  /** Splits at document markers; "---" and "..." in column 0 always end a document in YAML. */
  function split(text) {
    const segments = [];
    let current = { start: 0, lines: [] };
    const close = (end) => {
      if (end > current.start) segments.push({ ...current, end });
      current = { start: end, lines: [] };
    };
    let pos = 0;
    while (pos < text.length) {
      const newline = text.indexOf('\n', pos);
      const next = newline < 0 ? text.length : newline + 1;
      const line = text.slice(pos, newline < 0 ? text.length : newline);
      if (/^---([ \t]|$)/.test(line)) close(pos);
      current.lines.push({ start: pos, line });
      if (/^\.\.\.([ \t]|$)/.test(line)) close(next);
      pos = next;
    }
    close(text.length);
    for (const segment of segments) {
      const first = segment.lines.find(({ line }) => !/^\s*(#.*)?$/.test(line) && !/^%/.test(line)
        && !/^(---|\.\.\.)[ \t]*(#.*)?$/.test(line));
      segment.bodyStart = first ? first.start : null;
      const last = segment.lines.at(-1);
      segment.bodyEnd = /^\.\.\.([ \t]|$)/.test(last.line) ? last.start : segment.end;
    }
    return segments;
  }

  function parseBody(body) {
    const info = { yaml: null, errors: [], warnings: [], js: undefined, aliasProblem: false };
    try {
      const doc = YAML.parseDocument(body, PARSE);
      info.yaml = doc;
      info.errors = doc.errors.map((e) => ({ offset: e.pos?.[0] ?? 0, detail: e.message.split('\n')[0] }));
      info.warnings = doc.warnings.map((e) => ({ offset: e.pos?.[0] ?? 0, detail: e.message.split('\n')[0] }));
      if (info.errors.length) return info;

      let aliases = 0;
      YAML.visit(doc, {
        Alias: () => { aliases += 1; },
        Map: (_, node) => {
          const seen = new Set();
          for (const pair of node.items) {
            const key = YAML.isScalar(pair.key) ? str(pair.key.value) : null;
            if (key === null || key === '<<') continue;
            if (seen.has(key)) info.errors.push({ offset: pair.key.range?.[0] ?? 0, key: clip(key), detail: `Duplicate key "${clip(key)}"` });
            seen.add(key);
          }
        },
      });
      if (info.errors.length) return info;
      if (aliases > MAX_ALIASES) info.aliasProblem = true;
      else {
        try {
          info.js = doc.toJS({ maxAliasCount: MAX_ALIASES });
        } catch {
          info.aliasProblem = true;
        }
      }
    } catch (e) {
      // Pathological nesting can overflow the stack inside the library.
      info.errors.push({ offset: 0, detail: e instanceof RangeError ? 'The document is nested too deeply' : String(e.message).split('\n')[0] });
    }
    return info;
  }

  function load(input) {
    const source = String(input ?? '');
    const bom = source.startsWith('﻿') ? '﻿' : '';
    const crlf = source.includes('\r\n');
    const text = source.slice(bom.length).replace(/\r\n/g, '\n');
    const state = { text, bom, eol: crlf ? '\r\n' : '\n', segments: [], docs: [], tooLarge: false, tooMany: false, starts: [0] };
    if (text.length > MAX_LENGTH) {
      state.tooLarge = true;
      return state;
    }
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) state.starts.push(i + 1);
    state.segments = split(text);
    const content = state.segments.filter((s) => s.bodyStart !== null);
    state.tooMany = content.length > MAX_DOCS;
    state.docs = content.slice(0, MAX_DOCS).map((segment, index) => ({
      index, segment, offset: segment.bodyStart, ...parseBody(text.slice(segment.bodyStart, segment.bodyEnd)),
    }));
    return state;
  }

  const lineAt = (state, offset) => {
    let low = 0;
    let high = state.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (state.starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };

  const keyText = (key) => str(YAML.isScalar(key) ? key.value : key);
  const findPair = (node, key) => node.items.find((p) => keyText(p.key) === String(key));

  /** Line of the deepest node that exists along the path. */
  function lineOf(state, doc, path = []) {
    let node = doc.yaml?.contents;
    let offset = node?.range?.[0] ?? 0;
    for (const key of path) {
      if (YAML.isAlias(node)) node = node.resolve(doc.yaml);
      if (YAML.isMap(node)) {
        const pair = findPair(node, key);
        if (!pair) break;
        offset = pair.key?.range?.[0] ?? offset;
        node = pair.value;
      } else if (YAML.isSeq(node) && node.items[key]) {
        node = node.items[key];
        offset = node.range?.[0] ?? offset;
      } else break;
    }
    return lineAt(state, doc.offset + offset);
  }

  const identity = (doc) => {
    if (doc.js === undefined) {
      const body = doc.segment.lines.map((l) => l.line);
      const kind = body.map((l) => /^kind:[ \t]*([A-Za-z]+)/.exec(l)?.[1]).find(Boolean);
      return { kind: kind ?? null, apiVersion: null, name: null, namespace: null };
    }
    const js = map(doc.js);
    const meta = map(js.metadata);
    return { kind: str(js.kind), apiVersion: str(js.apiVersion), name: str(meta.name) ?? str(meta.generateName), namespace: str(meta.namespace) };
  };

  function parse(text) {
    const state = load(text);
    if (state.tooLarge) return { docs: [], errors: [{ line: 1, message: t('en', 'k8s.diag.tooLarge', { limit: MAX_LENGTH / 1024 }) }] };
    const errors = [];
    const docs = state.docs.map((doc) => {
      for (const e of doc.errors) errors.push({ line: lineAt(state, doc.offset + e.offset), message: e.detail });
      if (doc.aliasProblem) errors.push({ line: lineAt(state, doc.offset), message: t('en', 'k8s.diag.aliases') });
      return { index: doc.index, ...identity(doc), line: lineAt(state, doc.offset) };
    });
    if (state.tooMany) errors.push({ line: 1, message: t('en', 'k8s.diag.tooManyDocs', { limit: MAX_DOCS }) });
    return { docs, errors };
  }

  // ----- file-wide index used by checks and the summary -----

  function index(state) {
    const objects = new Map(); // kind -> name -> [{ doc, js, namespace }]
    const workloads = [];
    for (const doc of state.docs) {
      const kind = knownKind(doc.js);
      if (!kind) continue;
      const meta = map(doc.js.metadata);
      const name = str(meta.name);
      const namespace = str(meta.namespace);
      if (name !== null) {
        if (!objects.has(kind)) objects.set(kind, new Map());
        if (!objects.get(kind).has(name)) objects.get(kind).set(name, []);
        objects.get(kind).get(name).push({ doc: doc.index, js: doc.js, namespace });
      }
      const pod = podInfo(doc.js);
      if (!pod) continue;
      const ports = containersOf(pod).filter((c) => !c.init).flatMap((c) => arr(c.c.ports).map(map));
      workloads.push({
        doc: doc.index, kind, name, namespace, labels: pod.labels,
        portNames: new Set(ports.map((p) => str(p.name))), portNumbers: new Set(ports.map((p) => p.containerPort)),
      });
    }
    const sameNamespace = (a, b) => !a || !b || a === b;
    return {
      workloads,
      sameNamespace,
      find: (kind, name, namespace) => objects.get(kind)?.get(name)?.find((o) => sameNamespace(o.namespace, namespace)) ?? null,
      elsewhere: (kind, name) => objects.get(kind)?.get(name)?.[0] ?? null,
      names: (kind) => [...(objects.get(kind)?.keys() ?? [])],
      select: (selector, namespace) => {
        const wanted = entries(selector);
        if (!wanted.length) return [];
        return workloads.filter((w) => sameNamespace(w.namespace, namespace)
          && wanted.every(([k, v]) => Object.hasOwn(w.labels, k) && str(w.labels[k]) === str(v)));
      },
    };
  }

  /** ConfigMap / Secret / PVC names a pod spec refers to. */
  function references(pod) {
    const refs = [];
    const add = (kind, name, path, extra = {}) => {
      if (str(name)) refs.push({ kind, name: str(name), path, ...extra });
    };
    for (const { c, path } of containersOf(pod)) {
      arr(c.env).forEach((e, i) => {
        for (const [field, kind] of [['configMapKeyRef', 'ConfigMap'], ['secretKeyRef', 'Secret']]) {
          const ref = map(map(map(e).valueFrom)[field]);
          add(kind, ref.name, [...path, 'env', i, 'valueFrom', field, 'name'], { key: str(ref.key), optional: ref.optional === true });
        }
      });
      arr(c.envFrom).forEach((e, i) => {
        for (const [field, kind] of [['configMapRef', 'ConfigMap'], ['secretRef', 'Secret']]) {
          const ref = map(map(e)[field]);
          add(kind, ref.name, [...path, 'envFrom', i, field, 'name'], { optional: ref.optional === true });
        }
      });
    }
    arr(pod.spec.volumes).forEach((raw, i) => {
      const volume = map(raw);
      const path = [...pod.path, 'volumes', i];
      add('ConfigMap', map(volume.configMap).name, [...path, 'configMap', 'name'], { optional: map(volume.configMap).optional === true });
      add('Secret', map(volume.secret).secretName, [...path, 'secret', 'secretName'], { optional: map(volume.secret).optional === true });
      add('PersistentVolumeClaim', map(volume.persistentVolumeClaim).claimName, [...path, 'persistentVolumeClaim', 'claimName']);
      for (const source of arr(map(volume.projected).sources)) {
        add('ConfigMap', map(map(source).configMap).name, [...path, 'projected'], { optional: map(map(source).configMap).optional === true });
        add('Secret', map(map(source).secret).name, [...path, 'projected'], { optional: map(map(source).secret).optional === true });
      }
    });
    arr(pod.spec.imagePullSecrets).forEach((s, i) => add('Secret', map(s).name, [...pod.path, 'imagePullSecrets', i, 'name']));
    return refs;
  }

  // ----- validation -----

  function validate(text, { lang = 'en', image = null } = {}) {
    const state = load(text);
    const out = [];
    const push = (severity, line, doc, code, key, params) => out.push({ severity, line, doc, code, message: t(lang, key, params) });
    if (state.tooLarge) {
      push('error', 1, 0, 'too-large', 'k8s.diag.tooLarge', { limit: MAX_LENGTH / 1024 });
      return out;
    }
    if (state.tooMany) push('error', 1, 0, 'too-many-docs', 'k8s.diag.tooManyDocs', { limit: MAX_DOCS });

    const idx = index(state);
    const seen = new Set();
    for (const doc of state.docs) {
      let count = 0;
      const at = (severity, path, code, key, params) => {
        if (count++ < MAX_DIAGNOSTICS_PER_DOC) push(severity, lineOf(state, doc, path), doc.index, code, key, params);
      };
      const raw = (severity, offset, code, key, params) => {
        if (count++ < MAX_DIAGNOSTICS_PER_DOC) push(severity, lineAt(state, doc.offset + offset), doc.index, code, key, params);
      };
      // Later syntax errors are mostly noise caused by the first one.
      for (const e of doc.errors.slice(0, 5)) {
        if (e.key !== undefined) raw('error', e.offset, 'duplicate-key', 'k8s.diag.duplicateKey', { key: e.key });
        else raw('error', e.offset, 'syntax', 'k8s.diag.syntax', { detail: e.detail });
      }
      if (doc.errors.length) continue;
      for (const w of doc.warnings) raw('warning', w.offset, 'yaml', 'k8s.diag.yamlWarning', { detail: w.detail });
      if (doc.aliasProblem) {
        raw('error', 0, 'aliases', 'k8s.diag.aliases');
        continue;
      }
      checkObject({ doc, js: doc.js, idx, seen, image, lang, at });
    }

    const rank = { error: 0, warning: 1, info: 2 };
    return out.sort((a, b) => a.line - b.line || rank[a.severity] - rank[b.severity]);
  }

  function checkObject(ctx) {
    const { js, at, seen } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    if (!isMap(js)) return error([], 'not-object', 'k8s.diag.notObject');
    const kind = str(js.kind);
    if (!kind) return error(['kind'], 'kind', 'k8s.diag.required', { field: 'kind' });
    if (!knownKind(js)) return at('info', ['kind'], 'unsupported-kind', 'k8s.diag.unsupported', { kind: clip(kind) });

    const apiVersion = str(js.apiVersion);
    if (!apiVersion) error(['apiVersion'], 'api-version', 'k8s.diag.required', { field: 'apiVersion' });
    else if (apiVersion !== API_VERSIONS[kind]) {
      error(['apiVersion'], 'api-version', 'k8s.diag.apiVersion', { kind, expected: API_VERSIONS[kind], value: clip(apiVersion) });
    }

    const meta = map(js.metadata);
    const name = str(meta.name);
    if (!name) {
      if (!(kind === 'Job' && str(meta.generateName))) error(['metadata', 'name'], 'name', 'k8s.diag.required', { field: 'metadata.name' });
    } else {
      if (typeof meta.name !== 'string' || !validName(kind, name)) {
        error(['metadata', 'name'], 'name', 'k8s.diag.name', { field: 'metadata.name', value: clip(name) });
      }
      const identityKey = JSON.stringify([kind, str(meta.namespace), name]);
      if (seen.has(identityKey)) error(['metadata', 'name'], 'duplicate-object', 'k8s.diag.duplicateObject', { kind, name: clip(name) });
      seen.add(identityKey);
    }
    const namespace = str(meta.namespace);
    if (namespace !== null && (namespace.length > 63 || !DNS_LABEL.test(namespace))) {
      error(['metadata', 'namespace'], 'name', 'k8s.diag.name', { field: 'metadata.namespace', value: clip(namespace) });
    }
    ctx.kind = kind;
    ctx.namespace = namespace;
    for (const [key, value] of entries(meta.annotations)) {
      const problem = str(value) === null ? null : checkAnnotation(key, str(value));
      const path = ['metadata', 'annotations', key];
      if (problem === 'invalid') at('warning', path, 'annotation', 'k8s.diag.annotationValue', { key: clip(key), value: clip(value) });
      if (problem === 'no-unit') at('warning', path, 'annotation', 'k8s.diag.annotationUnit', { key: clip(key), value: clip(value) });
    }
    for (const [key, value] of entries(meta.labels)) {
      const text = str(value);
      if (text === null || !LABEL_VALUE.test(text)) at('error', ['metadata', 'labels', key], 'label', 'k8s.diag.labelValue', { key: clip(key), value: clip(value) });
    }

    if (!['ConfigMap', 'Secret', 'ServiceAccount', 'Namespace', ...RBAC_KINDS].includes(kind) && !isMap(js.spec)) return error(['spec'], 'spec', 'k8s.diag.required', { field: 'spec' });
    // When the file creates namespaces, objects should use one of them.
    const declared = ctx.idx.names('Namespace');
    if (namespace && kind !== 'Namespace' && declared.length && !declared.includes(namespace)) {
      at('info', ['metadata', 'namespace'], 'namespace-external', 'k8s.diag.namespaceExternal', { name: clip(namespace) });
    }
    if (Object.hasOwn(POD_PATHS, kind)) checkWorkload(ctx);
    else if (kind === 'Service') checkService(ctx);
    else if (kind === 'ConfigMap' || kind === 'Secret') checkData(ctx);
    else if (kind === 'Ingress') checkIngress(ctx);
    else if (kind === 'Route') checkRoute(ctx);
    else if (kind === 'PersistentVolume') checkVolume(ctx);
    else if (kind === 'ServiceAccount') checkServiceAccount(ctx);
    else if (kind === 'Namespace') checkNamespace(ctx);
    else if (kind === 'Role' || kind === 'ClusterRole') checkRole(ctx);
    else if (BINDING_KINDS.includes(kind)) checkBinding(ctx);
    else if (kind === 'HorizontalPodAutoscaler') checkAutoscaler(ctx);
    else if (kind === 'NetworkPolicy') checkNetworkPolicy(ctx);
    else if (kind === 'PodDisruptionBudget') checkDisruptionBudget(ctx);
    else if (kind === 'ResourceQuota') checkQuota(ctx);
    else if (kind === 'LimitRange') checkLimitRange(ctx);
    else checkClaim(ctx);
    checkCounts(ctx);
    return undefined;
  }

  // Counts and durations that must be whole numbers of zero or more.
  function checkCounts(ctx) {
    const { js, at, kind } = ctx;
    const places = {
      Deployment: [['spec']], StatefulSet: [['spec']], DaemonSet: [['spec']], Job: [['spec']], CronJob: [['spec'], ['spec', 'jobTemplate', 'spec']],
    }[kind] ?? [];
    const keys = ['successfulJobsHistoryLimit', 'failedJobsHistoryLimit', 'startingDeadlineSeconds', 'backoffLimit', 'completions', 'parallelism',
      'activeDeadlineSeconds', 'ttlSecondsAfterFinished', 'replicas', 'revisionHistoryLimit', 'minReadySeconds'];
    for (const base of places) {
      for (const key of keys) {
        const value = get(js, [...base, key]);
        if (value !== undefined && value !== null && !(Number.isInteger(value) && value >= 0)) {
          at('error', [...base, key], 'count', 'k8s.diag.count', { field: key, value: clip(value) });
        }
      }
    }
  }

  function reference(ctx, kind, name, path, { key = null, optional = false } = {}) {
    const found = ctx.idx.find(kind, name, ctx.namespace);
    if (!found) {
      const other = ctx.idx.elsewhere(kind, name);
      // It is in the file, only in another namespace: almost certainly a mistake.
      if (other) ctx.at('warning', path, 'namespace-mismatch', 'k8s.diag.otherNamespace', { kind, name: clip(name), namespace: clip(other.namespace), own: clip(ctx.namespace) });
      else if (!optional) ctx.at('info', path, 'ref-external', 'k8s.diag.refExternal', { kind, name: clip(name) });
      return null;
    }
    if (key !== null && !optional) {
      const has = ['data', 'stringData', 'binaryData'].some((f) => Object.hasOwn(map(found.js[f]), key));
      if (!has) ctx.at('warning', path, 'missing-key', 'k8s.diag.missingKey', { kind, name: clip(name), key: clip(key) });
    }
    return found;
  }

  function checkWorkload(ctx) {
    const { js, kind, at } = ctx;
    const info = podInfo(js);
    const account = str(info?.spec.serviceAccountName);
    if (account && account !== 'default') reference(ctx, 'ServiceAccount', account, [...info.path, 'serviceAccountName']);
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    const pod = podInfo(js);

    if (kind === 'DaemonSet' && spec.replicas !== undefined) at('warning', ['spec', 'replicas'], 'daemonset-replicas', 'k8s.diag.daemonReplicas');
    if (kind === 'Deployment' || kind === 'StatefulSet' || kind === 'DaemonSet') {
      const match = map(map(spec.selector).matchLabels);
      const expressions = arr(map(spec.selector).matchExpressions);
      if (!entries(match).length && !expressions.length) error(['spec', 'selector'], 'selector-missing', 'k8s.diag.selectorMissing');
      for (const [k, v] of entries(match)) {
        if (!Object.hasOwn(pod.labels, k) || str(pod.labels[k]) !== str(v)) {
          error(['spec', 'selector', 'matchLabels', k], 'selector-mismatch', 'k8s.diag.selectorMismatch', { label: `${clip(k)}=${clip(v)}` });
        }
      }
      if (kind !== 'DaemonSet' && spec.replicas !== undefined && !(Number.isInteger(spec.replicas) && spec.replicas >= 0)) {
        error(['spec', 'replicas'], 'type', 'k8s.diag.type', { field: 'spec.replicas', expected: 'integer >= 0' });
      }
      const policy = pod.spec.restartPolicy;
      if (policy !== undefined && policy !== 'Always') error([...pod.path, 'restartPolicy'], 'restart-policy', 'k8s.diag.restartPolicyAlways');
      if (kind === 'StatefulSet' && str(spec.serviceName)) reference(ctx, 'Service', str(spec.serviceName), ['spec', 'serviceName']);
    } else if (!['OnFailure', 'Never'].includes(pod.spec.restartPolicy)) {
      error([...pod.path, 'restartPolicy'], 'restart-policy', 'k8s.diag.restartPolicyJob');
    }

    if (kind === 'CronJob') {
      const schedule = str(spec.schedule);
      if (!schedule) error(['spec', 'schedule'], 'schedule', 'k8s.diag.required', { field: 'spec.schedule' });
      else if (!validSchedule(schedule)) error(['spec', 'schedule'], 'schedule', 'k8s.diag.schedule', { value: clip(schedule) });
    }

    checkPod(ctx, pod);
  }

  function checkPod(ctx, pod) {
    const { at, image } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const warn = (path, code, key, params) => at('warning', path, code, key, params);
    if (!arr(pod.spec.containers).length) error([...pod.path, 'containers'], 'containers', 'k8s.diag.required', { field: 'containers' });
    for (const field of ['containers', 'initContainers', 'volumes']) {
      if (pod.spec[field] !== undefined && pod.spec[field] !== null && !Array.isArray(pod.spec[field])) {
        error([...pod.path, field], 'type', 'k8s.diag.type', { field, expected: 'list' });
      }
    }

    const volumes = new Set([
      ...arr(pod.spec.volumes).map((v) => str(map(v).name)),
      ...arr(map(ctx.js.spec).volumeClaimTemplates).map((v) => str(map(map(v).metadata).name)),
    ]);
    const names = new Set();
    const portNames = new Set();
    const declared = new Set();
    const containers = containersOf(pod);
    const podSecurity = map(pod.spec.securityContext);

    for (const { c, path, init } of containers) {
      const name = str(c.name);
      const shown = clip(name ?? '?');
      if (!name) error([...path, 'name'], 'container-name', 'k8s.diag.required', { field: 'name' });
      else {
        if (name.length > 63 || !DNS_LABEL.test(name)) error([...path, 'name'], 'container-name', 'k8s.diag.name', { field: 'name', value: shown });
        if (names.has(name)) error([...path, 'name'], 'duplicate-name', 'k8s.diag.duplicateName', { name: shown });
        names.add(name);
      }

      checkImage(ctx, c, path);

      if (c.ports !== undefined && c.ports !== null && !Array.isArray(c.ports)) error([...path, 'ports'], 'type', 'k8s.diag.type', { field: 'ports', expected: 'list' });
      arr(c.ports).forEach((raw, i) => {
        const port = map(raw);
        const where = [...path, 'ports', i];
        if (!isPort(port.containerPort)) error([...where, 'containerPort'], 'port-range', 'k8s.diag.port', { field: 'containerPort', value: clip(port.containerPort) });
        else if (!init) declared.add(`${port.containerPort}/${(str(port.protocol) ?? 'TCP').toLowerCase()}`);
        if (port.name !== undefined) {
          const portName = str(port.name) ?? '';
          if (portName.length > 15 || !DNS_LABEL.test(portName) || !/[a-z]/.test(portName)) {
            error([...where, 'name'], 'port-name', 'k8s.diag.portName', { value: clip(portName) });
          }
          if (portNames.has(portName)) error([...where, 'name'], 'duplicate-name', 'k8s.diag.duplicateName', { name: clip(portName) });
          portNames.add(portName);
        }
        if (port.protocol !== undefined && !['TCP', 'UDP', 'SCTP'].includes(port.protocol)) {
          error([...where, 'protocol'], 'protocol', 'k8s.diag.protocol', { value: clip(port.protocol) });
        }
      });

      checkResources(ctx, c, path, shown, init);

      const security = map(c.securityContext);
      if (security.privileged === true) warn([...path, 'securityContext', 'privileged'], 'privileged', 'k8s.diag.privileged', { name: shown });
      const nonRoot = security.runAsNonRoot ?? podSecurity.runAsNonRoot;
      const uid = security.runAsUser ?? podSecurity.runAsUser;
      if (nonRoot === true && uid === 0) error([...path, 'securityContext'], 'root-uid', 'k8s.diag.rootUid');
      else if (nonRoot !== true && !(Number.isInteger(uid) && uid > 0)) warn(path, 'run-as-non-root', 'k8s.diag.runAsNonRoot', { name: shown });

      checkEnv(ctx, c, path);

      arr(c.volumeMounts).forEach((m, i) => {
        const volume = str(map(m).name);
        if (volume && !volumes.has(volume)) error([...path, 'volumeMounts', i, 'name'], 'volume-mount', 'k8s.diag.volumeMissing', { name: clip(volume) });
      });

      if (image && !init) checkLinkedContainer(ctx, c, path, nonRoot, uid);
    }

    for (const ref of references(pod)) reference(ctx, ref.kind, ref.name, ref.path, ref);
    arr(pod.spec.tolerations).forEach((raw, i) => {
      const entry = map(raw);
      const where = [...pod.path, 'tolerations', i];
      if (entry.effect !== undefined && !EFFECTS.includes(entry.effect)) error([...where, 'effect'], 'toleration', 'k8s.diag.tolerationEffect', { value: clip(entry.effect) });
      if (entry.operator === 'Exists' && str(entry.value)) error([...where, 'value'], 'toleration', 'k8s.diag.tolerationValue');
      if (entry.operator !== 'Exists' && !str(entry.key)) error(where, 'toleration', 'k8s.diag.tolerationKey');
    });
    if (image) checkExposed(ctx, pod, declared);
  }

  function checkImage(ctx, c, path) {
    const value = str(c.image);
    if (!value) return ctx.at('error', [...path, 'image'], 'image', 'k8s.diag.required', { field: 'image' });
    // Values filled in later by templating tools cannot be checked.
    if (value.includes('{{') || value.includes('$')) return undefined;
    const ref = value.length > 500 ? { ok: false, key: 'ref.repo', params: { value: clip(value) } } : parseImageRef(value);
    if (!ref.ok) {
      ctx.at('error', [...path, 'image'], 'image-invalid', 'k8s.diag.imageInvalid', { value: clip(value), detail: translate(ctx.lang, ref.key, ref.params) });
    } else if (!ref.digest && ref.tag === 'latest') {
      ctx.at('warning', [...path, 'image'], 'image-latest', 'k8s.diag.imageLatest', { value: clip(value) });
    }
    return undefined;
  }

  function checkResources(ctx, c, path, shown, init) {
    const resources = map(c.resources);
    const requests = map(resources.requests);
    const limits = map(resources.limits);
    if (!init) {
      if (!entries(requests).length) ctx.at('warning', [...path, 'resources'], 'no-requests', 'k8s.diag.noRequests', { name: shown });
      if (!entries(limits).length) ctx.at('warning', [...path, 'resources'], 'no-limits', 'k8s.diag.noLimits', { name: shown });
    }
    for (const [group, list] of [['requests', requests], ['limits', limits]]) {
      for (const [resource, value] of entries(list)) {
        if (quantity(value) === null) {
          ctx.at('error', [...path, 'resources', group, resource], 'quantity', 'k8s.diag.quantity', { field: `${group}.${clip(resource)}`, value: clip(value) });
        }
      }
    }
    // Devices such as GPUs: whole numbers, set in limits, and requests (if any) must be equal.
    const extended = (resource) => resource.includes('/') && !resource.startsWith('kubernetes.io/');
    for (const [group, list] of [['requests', requests], ['limits', limits]]) {
      for (const [resource, value] of entries(list)) {
        if (!extended(resource) || quantity(value) === null) continue;
        const path_ = [...path, 'resources', group, resource];
        if (!Number.isInteger(quantity(value))) ctx.at('error', path_, 'extended-integer', 'k8s.diag.extendedInteger', { resource: clip(resource), value: clip(value) });
        if (group !== 'requests') continue;
        if (!Object.hasOwn(limits, resource)) ctx.at('error', path_, 'extended-limit', 'k8s.diag.extendedLimit', { resource: clip(resource) });
        else if (quantity(limits[resource]) !== null && quantity(limits[resource]) !== quantity(value)) ctx.at('error', path_, 'extended-equal', 'k8s.diag.extendedEqual', { resource: clip(resource) });
      }
    }
    for (const [resource, value] of entries(requests)) {
      if (extended(resource)) continue;
      const request = quantity(value);
      const limit = Object.hasOwn(limits, resource) ? quantity(limits[resource]) : null;
      if (request !== null && limit !== null && request > limit) {
        ctx.at('error', [...path, 'resources', 'requests', resource], 'request-over-limit', 'k8s.diag.requestOverLimit', { resource: clip(resource) });
      }
    }
  }

  function checkEnv(ctx, c, path) {
    const { at } = ctx;
    if (c.env !== undefined && c.env !== null && !Array.isArray(c.env)) at('error', [...path, 'env'], 'type', 'k8s.diag.type', { field: 'env', expected: 'list' });
    const seen = new Set();
    arr(c.env).forEach((raw, i) => {
      const env = map(raw);
      const where = [...path, 'env', i];
      const name = str(env.name);
      if (!name) return at('error', where, 'env-name', 'k8s.diag.required', { field: 'env.name' });
      const shown = clip(name);
      if (seen.has(name)) at('warning', where, 'duplicate-env', 'k8s.diag.duplicateEnv', { name: shown });
      seen.add(name);
      const has = Object.hasOwn(env, 'value');
      const from = Object.hasOwn(env, 'valueFrom');
      if (has && from) at('error', where, 'env-value', 'k8s.diag.envBoth', { name: shown });
      else if (!has && !from) at('warning', where, 'env-value', 'k8s.diag.envNoValue', { name: shown });
      if (has && typeof env.value !== 'string') at('error', [...where, 'value'], 'env-type', 'k8s.diag.notString', { field: `env ${shown}` });
      if (typeof env.value === 'string' && env.value !== '' && plainSecret(name, env.value)) {
        at('warning', [...where, 'value'], 'plain-secret', 'k8s.diag.plainSecret', { name: shown });
      }
      return undefined;
    });
  }

  function plainSecret(name, value) {
    if (value.includes('$(') || value.includes('{{')) return false;
    if (URL_CREDENTIALS.test(value.slice(0, 2000))) return true;
    return SECRET_NAME.test(name) && !NOT_A_SECRET.test(name) && !/^(true|false|\d{1,6})$/i.test(value);
  }

  // ----- linked Dockerfile -----

  function exposedPorts(image) {
    const ports = [];
    for (const entry of arr(image.expose)) {
      const m = /^(\d+)(?:-(\d+))?(?:\/(\w+))?$/.exec(str(entry) ?? '');
      if (!m) continue;
      ports.push({ from: Number(m[1]), to: Number(m[2] ?? m[1]), protocol: (m[3] ?? 'tcp').toLowerCase(), text: str(entry) });
    }
    return ports;
  }

  function checkLinkedContainer(ctx, c, path, nonRoot, uid) {
    const { image, at } = ctx;
    const exposed = exposedPorts(image);
    arr(c.ports).forEach((raw, i) => {
      const port = map(raw);
      if (!isPort(port.containerPort)) return;
      const protocol = (str(port.protocol) ?? 'TCP').toLowerCase();
      if (exposed.some((e) => e.protocol === protocol && port.containerPort >= e.from && port.containerPort <= e.to)) return;
      // With nothing declared there is nothing to contradict, so only hint.
      at(exposed.length ? 'warning' : 'info', [...path, 'ports', i, 'containerPort'], 'port-not-exposed', 'k8s.diag.portNotExposed', { port: `${port.containerPort}/${protocol}` });
    });

    // An explicit runAsUser overrides whatever the image says.
    if (nonRoot === true && uid === undefined) {
      const where = [...path, 'securityContext'];
      const user = str(image.user);
      const id = (user ?? '').split(':')[0];
      if (!id) {
        if (image.known === false) at('warning', where, 'image-user', 'k8s.diag.userUnknownBase');
        else at('error', where, 'image-user', 'k8s.diag.userRoot', { user: 'root' });
      } else if (id === 'root' || /^0+$/.test(id)) at('error', where, 'image-user', 'k8s.diag.userRoot', { user: clip(user) });
      else if (!/^\d+$/.test(id)) at('warning', where, 'image-user-name', 'k8s.diag.userName', { user: clip(user) });
    }

    if (c.command !== undefined && c.command !== null) at('info', [...path, 'command'], 'command-override', 'k8s.diag.commandOverride');
    if (c.args !== undefined && c.args !== null) at('info', [...path, 'args'], 'args-override', 'k8s.diag.argsOverride');
  }

  function checkExposed(ctx, pod, declared) {
    // Batch pods do not usually serve traffic.
    if (ctx.kind === 'Job' || ctx.kind === 'CronJob') return;
    for (const e of exposedPorts(ctx.image)) {
      const used = [...declared].some((d) => {
        const [port, protocol] = d.split('/');
        return protocol === e.protocol && Number(port) >= e.from && Number(port) <= e.to;
      });
      if (!used) ctx.at('info', [...pod.path, 'containers'], 'expose-unused', 'k8s.diag.exposeUnused', { port: clip(e.text) });
    }
  }

  // ----- other kinds -----

  function checkService(ctx) {
    const { js, at, idx } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    const type = spec.type ?? 'ClusterIP';
    if (!['ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName'].includes(type)) {
      error(['spec', 'type'], 'service-type', 'k8s.diag.serviceType', { value: clip(type) });
    }
    if (type === 'ExternalName') {
      if (!str(spec.externalName)) error(['spec', 'externalName'], 'external-name', 'k8s.diag.required', { field: 'spec.externalName' });
      return;
    }
    const ports = arr(spec.ports).map(map);
    if (!ports.length && spec.clusterIP !== 'None') error(['spec', 'ports'], 'service-ports', 'k8s.diag.serviceNoPorts');

    const selected = idx.select(spec.selector, ctx.namespace);
    if (entries(spec.selector).length && !selected.length) {
      const params = { selector: clip(selectorText(spec.selector)) };
      const other = idx.select(spec.selector, null)[0];
      if (other && ctx.namespace) {
        at('warning', ['metadata', 'namespace'], 'namespace-mismatch', 'k8s.diag.selectorOtherNamespace', { namespace: clip(other.namespace), own: clip(ctx.namespace) });
      }
      if (idx.workloads.length) at('warning', ['spec', 'selector'], 'selector-no-match', 'k8s.diag.selectorNoMatch', params);
      else at('info', ['spec', 'selector'], 'selector-external', 'k8s.diag.selectorExternal', params);
    }

    const names = new Set();
    ports.forEach((port, i) => {
      const where = ['spec', 'ports', i];
      if (!isPort(port.port)) error([...where, 'port'], 'port-range', 'k8s.diag.port', { field: 'port', value: clip(port.port) });
      const name = str(port.name);
      if (!name && ports.length > 1) error(where, 'service-port-name', 'k8s.diag.servicePortName');
      if (name) {
        if (names.has(name)) error([...where, 'name'], 'duplicate-name', 'k8s.diag.duplicateName', { name: clip(name) });
        names.add(name);
      }
      if (port.protocol !== undefined && !['TCP', 'UDP', 'SCTP'].includes(port.protocol)) {
        error([...where, 'protocol'], 'protocol', 'k8s.diag.protocol', { value: clip(port.protocol) });
      }
      if (port.nodePort !== undefined && !(port.nodePort >= 30000 && port.nodePort <= 32767)) {
        at('warning', [...where, 'nodePort'], 'node-port', 'k8s.diag.nodePort', { value: clip(port.nodePort) });
      }
      const target = port.targetPort ?? port.port;
      if (typeof target === 'number') {
        if (!isPort(target)) error([...where, 'targetPort'], 'port-range', 'k8s.diag.port', { field: 'targetPort', value: clip(target) });
        else if (selected.length && selected.every((w) => w.portNumbers.size && !w.portNumbers.has(target))) {
          at('info', [...where, 'targetPort'], 'target-port', 'k8s.diag.targetPortUndeclared', { value: target });
        }
      } else if (selected.length && !selected.some((w) => w.portNames.has(str(target)))) {
        at('warning', [...where, 'targetPort'], 'target-port', 'k8s.diag.targetPortName', { value: clip(target) });
      }
    });
  }

  function checkData(ctx) {
    const { js, kind, at } = ctx;
    if (kind === 'Secret') {
      const type = str(js.type) ?? 'Opaque';
      const present = new Set([...Object.keys(map(js.data)), ...Object.keys(map(js.stringData))]);
      // Types with a domain of your own are allowed; a mistyped built-in one is not.
      const slash = type.indexOf('/');
      const domain = slash < 0 ? '' : type.slice(0, slash);
      const builtIn = domain === 'kubernetes.io' || domain.endsWith('.kubernetes.io');
      if (builtIn && !Object.hasOwn(SECRET_TYPES, type)) at('warning', ['type'], 'secret-type', 'k8s.diag.secretType', { value: clip(type) });
      for (const need of Object.hasOwn(SECRET_TYPES, type) ? SECRET_TYPES[type] : []) {
        if (!need.split('|').some((key) => present.has(key))) at('error', ['type'], 'secret-keys', 'k8s.diag.secretKeys', { type, key: need.split('|').join(' / ') });
      }
      if (type === 'kubernetes.io/service-account-token' && !str(map(map(js.metadata).annotations)['kubernetes.io/service-account.name'])) {
        at('error', ['metadata'], 'secret-keys', 'k8s.diag.serviceAccountName');
      }
    }
    for (const field of ['data', 'stringData', 'binaryData']) {
      if (js[field] === undefined || js[field] === null) continue;
      if (!isMap(js[field])) {
        at('error', [field], 'type', 'k8s.diag.type', { field, expected: 'mapping' });
        continue;
      }
      for (const [key, value] of entries(js[field])) {
        const path = [field, key];
        if (key.length > 253 || !DATA_KEY.test(key)) at('error', path, 'data-key', 'k8s.diag.dataKey', { key: clip(key) });
        if (typeof value !== 'string') {
          at('error', path, 'data-type', 'k8s.diag.notString', { field: `${field}.${clip(key)}` });
        } else if (field === 'binaryData' || (kind === 'Secret' && field === 'data')) {
          if (!decodeBase64(value).valid) at('error', path, 'base64', 'k8s.diag.base64', { key: clip(key) });
        } else if (kind === 'ConfigMap' && value !== '' && plainSecret(key, value)) {
          at('warning', path, 'plain-secret', 'k8s.diag.plainSecret', { name: clip(key) });
        }
      }
    }
  }

  /** A backend / target port must exist on the Service when the Service is in the file. */
  function servicePorts(found) {
    return arr(map(found.js.spec).ports).map(map);
  }

  function checkIngress(ctx) {
    const { js, at } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    for (const tls of arr(spec.tls)) {
      if (str(map(tls).secretName)) reference(ctx, 'Secret', str(map(tls).secretName), ['spec', 'tls']);
    }
    const backend = (value, path) => {
      const service = map(map(value).service);
      const name = str(service.name);
      if (!name) {
        if (!isMap(map(value).resource)) error(path, 'backend', 'k8s.diag.required', { field: 'backend.service.name' });
        return;
      }
      const port = map(service.port);
      const wanted = port.number ?? port.name;
      if (wanted === undefined) error([...path, 'service'], 'backend', 'k8s.diag.required', { field: 'backend.service.port' });
      else if (port.number !== undefined && !isPort(port.number)) {
        error([...path, 'service', 'port', 'number'], 'port-range', 'k8s.diag.port', { field: 'port.number', value: clip(port.number) });
      }
      const found = reference(ctx, 'Service', name, [...path, 'service', 'name']);
      if (!found || wanted === undefined) return;
      const ok = servicePorts(found).some((p) => (port.number !== undefined ? p.port === port.number : p.name === port.name));
      if (!ok) error([...path, 'service', 'port'], 'backend-port', 'k8s.diag.backendPort', { name: clip(name), port: clip(wanted) });
    };

    const rules = arr(spec.rules);
    if (!rules.length && !spec.defaultBackend) error(['spec'], 'rules', 'k8s.diag.noRules');
    if (spec.defaultBackend) backend(spec.defaultBackend, ['spec', 'defaultBackend']);
    rules.forEach((rule, i) => {
      const paths = arr(map(map(rule).http).paths);
      paths.forEach((raw, j) => {
        const entry = map(raw);
        const where = ['spec', 'rules', i, 'http', 'paths', j];
        if (!['Prefix', 'Exact', 'ImplementationSpecific'].includes(entry.pathType)) error([...where, 'pathType'], 'path-type', 'k8s.diag.pathType');
        const path = str(entry.path);
        if (entry.pathType !== 'ImplementationSpecific' && !path?.startsWith('/')) {
          error([...where, 'path'], 'path', 'k8s.diag.pathSlash', { value: clip(path ?? '') });
        }
        backend(entry.backend, [...where, 'backend']);
      });
    });
  }

  function checkRoute(ctx) {
    const { js, at } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    const to = map(spec.to);
    const name = str(to.name);
    const termination = map(spec.tls).termination;
    if (spec.tls && !['edge', 'passthrough', 'reencrypt'].includes(termination)) {
      error(['spec', 'tls', 'termination'], 'termination', 'k8s.diag.termination', { value: clip(termination) });
    }
    if (to.kind !== undefined && to.kind !== 'Service') error(['spec', 'to', 'kind'], 'route-target', 'k8s.diag.routeTarget');
    if (!name) return error(['spec', 'to', 'name'], 'backend', 'k8s.diag.required', { field: 'spec.to.name' });
    const found = reference(ctx, 'Service', name, ['spec', 'to', 'name']);
    const wanted = map(spec.port).targetPort;
    if (!found || wanted === undefined) return undefined;
    const ok = servicePorts(found).some((p) => (typeof wanted === 'number' ? (p.targetPort ?? p.port) === wanted : p.name === wanted || p.targetPort === wanted));
    if (!ok) at('warning', ['spec', 'port', 'targetPort'], 'backend-port', 'k8s.diag.backendPort', { name: clip(name), port: clip(wanted) });
    return undefined;
  }

  function checkClaim(ctx) {
    const { js, at } = ctx;
    const spec = map(js.spec);
    const modes = arr(spec.accessModes);
    if (!modes.length || !modes.every((m) => ACCESS_MODES.includes(m))) at('error', ['spec', 'accessModes'], 'access-modes', 'k8s.diag.accessModes');
    const volumeName = str(spec.volumeName);
    if (volumeName && !ctx.idx.find('PersistentVolume', volumeName, null)) {
      at('info', ['spec', 'volumeName'], 'volume-external', 'k8s.diag.volumeExternal', { name: clip(volumeName) });
    }
    const storage = get(spec, ['resources', 'requests', 'storage']);
    const path = ['spec', 'resources', 'requests', 'storage'];
    if (storage === undefined || storage === null) at('error', path, 'storage', 'k8s.diag.required', { field: 'spec.resources.requests.storage' });
    else if (!(quantity(storage) > 0)) at('error', path, 'quantity', 'k8s.diag.quantity', { field: 'storage', value: clip(storage) });
  }

  function checkVolume(ctx) {
    const { js, at } = ctx;
    const spec = map(js.spec);
    const error = (path, code, key, params) => at('error', path, code, key, params);
    if (ctx.namespace) at('warning', ['metadata', 'namespace'], 'cluster-scoped', 'k8s.diag.clusterScoped');
    const modes = arr(spec.accessModes);
    if (!modes.length || !modes.every((m) => ACCESS_MODES.includes(m))) error(['spec', 'accessModes'], 'access-modes', 'k8s.diag.accessModes');
    const storage = get(spec, ['capacity', 'storage']);
    const path = ['spec', 'capacity', 'storage'];
    if (storage === undefined || storage === null) error(path, 'storage', 'k8s.diag.required', { field: 'spec.capacity.storage' });
    else if (!(quantity(storage) > 0)) error(path, 'quantity', 'k8s.diag.quantity', { field: 'storage', value: clip(storage) });
    const policy = spec.persistentVolumeReclaimPolicy;
    if (policy !== undefined && !RECLAIM_POLICIES.includes(policy)) {
      error(['spec', 'persistentVolumeReclaimPolicy'], 'reclaim', 'k8s.diag.reclaim', { value: clip(policy) });
    }
    const sources = VOLUME_SOURCES.filter((source) => Object.hasOwn(spec, source));
    if (sources.length !== 1) error(['spec'], 'volume-source', 'k8s.diag.volumeSource');
    if (sources.includes('nfs')) {
      for (const key of ['server', 'path']) {
        if (!str(map(spec.nfs)[key])) error(['spec', 'nfs', key], 'volume-source', 'k8s.diag.required', { field: `spec.nfs.${key}` });
      }
    }
    const required = { hostPath: ['path'], local: ['path'], csi: ['driver', 'volumeHandle'], iscsi: ['targetPortal', 'iqn', 'lun'], fc: [] }[sources[0]] ?? [];
    for (const key of sources.length === 1 ? required : []) {
      const value = map(spec[sources[0]])[key];
      if (value === undefined || value === null || value === '') error(['spec', sources[0], key], 'volume-source', 'k8s.diag.required', { field: `spec.${sources[0]}.${key}` });
    }
    if (sources.includes('local') && !isMap(spec.nodeAffinity)) error(['spec', 'local'], 'volume-source', 'k8s.diag.localAffinity');
    if (sources.includes('hostPath')) at('warning', ['spec', 'hostPath'], 'host-path', 'k8s.diag.hostPath');
  }

  function checkServiceAccount(ctx) {
    const { js } = ctx;
    arr(js.imagePullSecrets).forEach((entry, n) => {
      const name = str(map(entry).name);
      if (name) reference(ctx, 'Secret', name, ['imagePullSecrets', n, 'name']);
    });
  }

  function checkNamespace(ctx) {
    const { js, at } = ctx;
    const meta = map(js.metadata);
    const name = str(meta.name) ?? '';
    if (ctx.namespace) at('warning', ['metadata', 'namespace'], 'cluster-scoped', 'k8s.diag.namespaceScoped');
    if (/^(kube|openshift)-/.test(name) || name === 'default') at('warning', ['metadata', 'name'], 'reserved-namespace', 'k8s.diag.reservedNamespace', { name: clip(name) });
    const level = str(map(meta.labels)['pod-security.kubernetes.io/enforce']);
    if (level !== null && !POD_SECURITY.includes(level)) {
      at('error', ['metadata', 'labels', 'pod-security.kubernetes.io/enforce'], 'pod-security', 'k8s.diag.podSecurity', { value: clip(level) });
    }
  }

  // ----- scaling, network and namespace limits -----

  function checkAutoscaler(ctx) {
    const { js, at } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    const target = map(spec.scaleTargetRef);
    const kind = str(target.kind);
    const name = str(target.name);
    for (const field of ['kind', 'name']) {
      if (!str(target[field])) error(['spec', 'scaleTargetRef', field], 'scale-target', 'k8s.diag.required', { field: `spec.scaleTargetRef.${field}` });
    }
    if (kind === 'DaemonSet') error(['spec', 'scaleTargetRef', 'kind'], 'scale-target', 'k8s.diag.scaleDaemon');
    const max = spec.maxReplicas;
    const min = spec.minReplicas ?? 1;
    if (!(Number.isInteger(max) && max >= 1)) error(['spec', 'maxReplicas'], 'replica-range', 'k8s.diag.type', { field: 'spec.maxReplicas', expected: 'integer >= 1' });
    if (!(Number.isInteger(min) && min >= 1)) error(['spec', 'minReplicas'], 'replica-range', 'k8s.diag.type', { field: 'spec.minReplicas', expected: 'integer >= 1' });
    else if (Number.isInteger(max) && min > max) error(['spec', 'minReplicas'], 'replica-range', 'k8s.diag.minOverMax', { min, max });

    const found = SCALE_TARGETS.includes(kind) && name ? reference(ctx, kind, name, ['spec', 'scaleTargetRef', 'name']) : null;
    if (found && get(found.js, ['spec', 'replicas']) !== undefined) at('info', ['spec', 'scaleTargetRef', 'name'], 'scale-replicas', 'k8s.diag.scaleReplicas', { kind, name: clip(name) });
    arr(spec.metrics).forEach((raw, i) => {
      const resource = map(map(raw).resource);
      const metric = str(resource.name);
      const goal = map(resource.target);
      if (map(raw).type !== 'Resource' || goal.type !== 'Utilization') return;
      const path = ['spec', 'metrics', i, 'resource', 'target', 'averageUtilization'];
      if (!(Number.isInteger(goal.averageUtilization) && goal.averageUtilization >= 1)) error(path, 'utilization', 'k8s.diag.type', { field: 'averageUtilization', expected: 'integer >= 1' });
      // A percentage is measured against the request, so every container needs one.
      const pod = found ? podInfo(found.js) : null;
      const missing = pod && containersOf(pod).filter((c) => !c.init).some((c) => {
        const resources = map(c.c.resources);
        return map(resources.requests)[metric] === undefined && map(resources.limits)[metric] === undefined;
      });
      if (missing) at('warning', ['spec', 'metrics', i, 'resource', 'name'], 'scale-request', 'k8s.diag.scaleRequest', { name: clip(name), resource: clip(metric) });
    });
    if (!arr(spec.metrics).length && spec.metrics !== undefined) error(['spec', 'metrics'], 'metrics', 'k8s.diag.required', { field: 'spec.metrics' });
  }

  // Pods chosen by a label selector; reports a selector that matches nothing in the file.
  function selectedPods(ctx, selector, path) {
    const labels = map(map(selector).matchLabels);
    if (!entries(labels).length) return arr(map(selector).matchExpressions).length ? [] : ctx.idx.workloads.filter((w) => ctx.idx.sameNamespace(w.namespace, ctx.namespace));
    const selected = ctx.idx.select(labels, ctx.namespace);
    if (!selected.length) {
      const params = { selector: clip(selectorText(labels)) };
      if (ctx.idx.workloads.length) ctx.at('warning', path, 'selector-no-match', 'k8s.diag.podSelectorNoMatch', params);
      else ctx.at('info', path, 'selector-external', 'k8s.diag.selectorExternal', params);
    }
    return selected;
  }

  function checkNetworkPolicy(ctx) {
    const { js, at } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    if (!isMap(spec.podSelector)) error(['spec', 'podSelector'], 'pod-selector', 'k8s.diag.required', { field: 'spec.podSelector' });
    else selectedPods(ctx, spec.podSelector, ['spec', 'podSelector']);
    if (isMap(spec.podSelector) && !Object.keys(spec.podSelector).length) at('info', ['spec', 'podSelector'], 'all-pods', 'k8s.diag.netAllPods');
    const types = arr(spec.policyTypes);
    if (types.some((x) => !POLICY_TYPES.includes(x))) error(['spec', 'policyTypes'], 'policy-types', 'k8s.diag.policyTypes');
    for (const [list, side, type] of [['ingress', 'from', 'Ingress'], ['egress', 'to', 'Egress']]) {
      if (spec[list] !== undefined && types.length && !types.includes(type)) at('warning', ['spec', list], 'policy-types', 'k8s.diag.netIgnored', { list, type });
      arr(spec[list]).forEach((rule, r) => {
        arr(map(rule).ports).forEach((p, n) => {
          const port = map(p).port;
          if (typeof port === 'number' && !isPort(port)) error(['spec', list, r, 'ports', n, 'port'], 'port-range', 'k8s.diag.port', { field: 'port', value: clip(port) });
        });
        arr(map(rule)[side]).forEach((peer, n) => {
          const block = map(map(peer).ipBlock);
          if (isMap(map(peer).ipBlock) && !/^[0-9a-fA-F:.]+\/\d{1,3}$/.test(str(block.cidr) ?? '')) {
            error(['spec', list, r, side, n, 'ipBlock', 'cidr'], 'cidr', 'k8s.diag.cidr', { value: clip(block.cidr ?? '') });
          }
        });
      });
    }
    // Restricting outbound traffic also blocks name lookups unless port 53 is allowed.
    if (types.includes('Egress') || spec.egress !== undefined) {
      const dns = arr(spec.egress).some((rule) => !arr(map(rule).ports).length || arr(map(rule).ports).some((p) => map(p).port === 53 || map(p).port === 'dns'));
      if (!dns) at('warning', ['spec', spec.egress === undefined ? 'policyTypes' : 'egress'], 'egress-dns', 'k8s.diag.netNoDns');
    }
  }

  function checkDisruptionBudget(ctx) {
    const { js, at } = ctx;
    const error = (path, code, key, params) => at('error', path, code, key, params);
    const spec = map(js.spec);
    const given = ['minAvailable', 'maxUnavailable'].filter((k) => spec[k] !== undefined && spec[k] !== null);
    if (given.length === 2) error(['spec', 'maxUnavailable'], 'budget', 'k8s.diag.budgetBoth');
    if (!given.length) at('warning', ['spec'], 'budget', 'k8s.diag.budgetNone');
    for (const key of given) {
      const value = spec[key];
      if (!(Number.isInteger(value) && value >= 0) && !/^(100|\d{1,2})%$/.test(str(value) ?? '')) {
        error(['spec', key], 'budget', 'k8s.diag.budgetValue', { field: key, value: clip(value) });
      }
    }
    if (!isMap(spec.selector)) return error(['spec', 'selector'], 'pod-selector', 'k8s.diag.required', { field: 'spec.selector' });
    for (const w of selectedPods(ctx, spec.selector, ['spec', 'selector'])) {
      if (!SCALE_TARGETS.includes(w.kind)) continue;
      const found = ctx.idx.find(w.kind, w.name, w.namespace);
      const replicas = get(found?.js, ['spec', 'replicas']) ?? 1;
      if (spec.maxUnavailable === 0 || spec.minAvailable === '100%' || (Number.isInteger(spec.minAvailable) && spec.minAvailable >= replicas)) {
        at('warning', ['spec', given[0]], 'budget-blocks', 'k8s.diag.budgetBlocks', { name: clip(w.name), replicas });
      }
    }
    return undefined;
  }

  const checkQuantities = (ctx, values, path) => {
    for (const [key, value] of entries(values)) {
      if ((quantity(value) ?? -1) < 0) ctx.at('error', [...path, key], 'quantity', 'k8s.diag.quantity', { field: key, value: clip(value) });
    }
  };

  function checkQuota(ctx) {
    const hard = map(map(ctx.js.spec).hard);
    if (!entries(hard).length) ctx.at('error', ['spec', 'hard'], 'quota-empty', 'k8s.diag.required', { field: 'spec.hard' });
    checkQuantities(ctx, hard, ['spec', 'hard']);
    if (Object.keys(hard).some((k) => /^(requests\.|limits\.)?(cpu|memory)$/.test(k))) ctx.at('info', ['spec', 'hard'], 'quota-requests', 'k8s.diag.quotaNeedsRequests');
  }

  function checkLimitRange(ctx) {
    const { js, at } = ctx;
    const limits = arr(map(js.spec).limits).map(map);
    if (!limits.length) at('error', ['spec', 'limits'], 'limits-empty', 'k8s.diag.required', { field: 'spec.limits' });
    limits.forEach((limit, i) => {
      const where = ['spec', 'limits', i];
      if (!LIMIT_TYPES.includes(limit.type)) at('error', [...where, 'type'], 'limit-type', 'k8s.diag.limitType', { value: clip(limit.type ?? '') });
      for (const field of ['min', 'max', 'default', 'defaultRequest']) checkQuantities(ctx, limit[field], [...where, field]);
      // Each of these must not be larger than the ones after it.
      const order = ['min', 'defaultRequest', 'default', 'max'];
      for (const resource of ['cpu', 'memory', 'storage']) {
        const set = order.map((field) => ({ field, value: map(limit[field])[resource] })).filter((x) => quantity(x.value) !== null);
        set.slice(1).forEach((high, n) => {
          const low = set[n];
          if (quantity(low.value) > quantity(high.value)) at('error', [...where, high.field, resource], 'limit-order', 'k8s.diag.limitOrder', { low: low.field, high: high.field, resource });
        });
      }
    });
  }

  // ----- RBAC -----

  function checkRole(ctx) {
    const { js, at, kind } = ctx;
    if (kind === 'ClusterRole' && ctx.namespace) at('warning', ['metadata', 'namespace'], 'cluster-scoped', 'k8s.diag.rbacClusterScoped', { kind });
    if (js.rules !== undefined && js.rules !== null && !Array.isArray(js.rules)) return at('error', ['rules'], 'type', 'k8s.diag.type', { field: 'rules', expected: 'list' });
    if (!arr(js.rules).length && !isMap(js.aggregationRule)) at('info', ['kind'], 'rbac-empty', 'k8s.diag.rbacEmpty');
    arr(js.rules).forEach((raw, i) => {
      const rule = map(raw);
      const where = ['rules', i];
      const verbs = arr(rule.verbs).map(str);
      const resources = arr(rule.resources).map(str);
      const groups = arr(rule.apiGroups).map(str);
      if (!verbs.length) at('error', [...where, 'verbs'], 'rbac-verbs', 'k8s.diag.required', { field: 'rules.verbs' });
      for (const verb of verbs) {
        if (!VERBS.includes(verb) && !SPECIAL_VERBS.includes(verb)) at('warning', [...where, 'verbs'], 'rbac-verb', 'k8s.diag.rbacVerb', { verb: clip(verb) });
      }
      if (arr(rule.nonResourceURLs).length) {
        if (kind !== 'ClusterRole') at('error', [...where, 'nonResourceURLs'], 'rbac-url', 'k8s.diag.rbacUrls');
        return;
      }
      const earlier = arr(js.rules).slice(0, i).map(map);
      if (verbs.length && resources.length && groups.length && !rule.resourceNames
        && groups.every((g) => resources.every((r) => verbs.every((v) => groupOf(r) !== null && groupOf(r) !== g ? true : covers(earlier, g, r, v))))) {
        at('warning', where, 'rbac-duplicate', 'k8s.diag.rbacDuplicate');
      }
      if (!resources.length) at('error', [...where, 'resources'], 'rbac-resources', 'k8s.diag.required', { field: 'rules.resources' });
      if (!groups.length) at('error', [...where, 'apiGroups'], 'rbac-groups', 'k8s.diag.required', { field: 'rules.apiGroups' });
      for (const resource of resources) {
        const group = groupOf(resource);
        if (group !== null && groups.length && !groups.includes(group) && !groups.includes('*')) {
          at('warning', [...where, 'apiGroups'], 'rbac-group', 'k8s.diag.rbacGroup', { resource: clip(resource), group: group || '""' });
        }
        if (kind === 'Role' && isClusterResource(resource)) at('warning', [...where, 'resources'], 'rbac-cluster-resource', 'k8s.diag.rbacClusterResource', { resource: clip(resource) });
      }
      if ([...verbs, ...resources, ...groups].includes('*')) at('warning', where, 'rbac-wildcard', 'k8s.diag.rbacWildcard');
      if (verbs.some((v) => ['escalate', 'bind', 'impersonate'].includes(v))) at('warning', [...where, 'verbs'], 'rbac-escalate', 'k8s.diag.rbacEscalate');
      if (resources.includes('secrets') && verbs.some((v) => ['get', 'list', 'watch', '*'].includes(v))) at('info', [...where, 'resources'], 'rbac-secrets', 'k8s.diag.rbacSecrets');
    });
    return undefined;
  }

  function checkBinding(ctx) {
    const { js, at, kind } = ctx;
    const cluster = kind === 'ClusterRoleBinding';
    const need = (path, field) => at('error', path, 'rbac-binding', 'k8s.diag.required', { field });
    if (cluster && ctx.namespace) at('warning', ['metadata', 'namespace'], 'cluster-scoped', 'k8s.diag.rbacClusterScoped', { kind });
    const role = map(js.roleRef);
    const roleKind = str(role.kind);
    const roleName = str(role.name);
    if (role.apiGroup !== RBAC_GROUP) at('error', ['roleRef', 'apiGroup'], 'rbac-binding', 'k8s.diag.rbacApiGroup', { group: RBAC_GROUP });
    const allowed = cluster ? ['ClusterRole'] : ['Role', 'ClusterRole'];
    if (!allowed.includes(roleKind)) at('error', ['roleRef', 'kind'], 'rbac-binding', 'k8s.diag.rbacRoleKind', { kinds: allowed.join(' / ') });
    if (!roleName) need(['roleRef', 'name'], 'roleRef.name');
    else if (roleName === 'cluster-admin') at('warning', ['roleRef', 'name'], 'rbac-admin', 'k8s.diag.rbacClusterAdmin');
    else if (allowed.includes(roleKind) && !DEFAULT_CLUSTER_ROLES.includes(roleName)) reference(ctx, roleKind, roleName, ['roleRef', 'name']);
    if (!arr(js.subjects).length) at('warning', ['kind'], 'rbac-subjects', 'k8s.diag.rbacNoSubjects');
    arr(js.subjects).forEach((raw, i) => {
      const subject = map(raw);
      const where = ['subjects', i];
      const type = str(subject.kind);
      const name = str(subject.name);
      if (!['ServiceAccount', 'User', 'Group'].includes(type)) at('error', [...where, 'kind'], 'rbac-binding', 'k8s.diag.rbacSubjectKind');
      if (!name) need([...where, 'name'], 'subjects.name');
      const same = JSON.stringify(['grant', kind, ctx.namespace, roleKind, roleName, type, name, str(subject.namespace)]);
      if (name && roleName && ctx.seen.has(same)) at('warning', where, 'rbac-duplicate', 'k8s.diag.rbacDuplicateBinding', { name: clip(name) });
      ctx.seen.add(same);
      if (type !== 'ServiceAccount') return;
      const namespace = str(subject.namespace);
      if (cluster && !namespace) at('error', [...where, 'namespace'], 'rbac-binding', 'k8s.diag.rbacSubjectNamespace');
      if (name && name !== 'default') {
        const target = namespace ?? ctx.namespace;
        if (!ctx.idx.find('ServiceAccount', name, target)) {
          const other = ctx.idx.elsewhere('ServiceAccount', name);
          if (other) at('warning', [...where, 'namespace'], 'namespace-mismatch', 'k8s.diag.otherNamespace', { kind: 'ServiceAccount', name: clip(name), namespace: clip(other.namespace), own: clip(target) });
          else at('info', [...where, 'name'], 'ref-external', 'k8s.diag.refExternal', { kind: 'ServiceAccount', name: clip(name) });
        }
      }
    });
  }

  // ----- form model -----

  function form(text, docIndex) {
    const doc = load(text).docs[docIndex];
    if (!doc || !isMap(doc.js)) return { kind: doc ? identity(doc).kind : null, groups: [] };
    const js = doc.js;
    const kind = knownKind(js);
    const groups = [];

    const group = (id, labelKey, fields, add, label) => {
      const entry = { id, labelKey, fields };
      if (add) entry.add = add;
      if (label !== undefined) entry.label = label;
      groups.push(entry);
    };
    const field = (path, labelKey, type, fallback = '', extra = {}) => {
      const current = get(js, path);
      let value;
      if (type === 'boolean') value = typeof current === 'boolean' ? current : fallback === true;
      else if (type === 'number' && typeof current === 'number') value = current;
      else value = str(current) ?? (current === undefined || current === null ? str(fallback) ?? '' : '');
      const shownType = type === 'number' && typeof value === 'string' && value !== '' ? 'string'
        : type === 'string' && typeof value === 'string' && value.includes('\n') ? 'text' : type;
      return { path, labelKey, label: String(path.at(-1)), type: shownType, value, ...extra };
    };
    const select = (path, labelKey, options) => {
      const f = field(path, labelKey, 'select');
      f.options = options.includes(f.value) ? options : [...options, f.value];
      return f;
    };
    const adder = (type, path, labelKey, inputs) => ({
      type, path, labelKey,
      inputs: inputs.map(([name, key, inputType = 'string', extra = {}]) => ({ name, labelKey: `k8s.field.${key}`, type: inputType, ...extra })),
    });
    /** A list of strings shown as checkboxes; values that are not offered are kept as boxes too. */
    const checks = (path, labelKey, offered, extra = {}) => {
      const value = arr(get(js, path)).map((v) => str(v) ?? '');
      return { path, labelKey, label: String(path.at(-1)), type: 'checks', value, options: [...new Set([...offered, ...value])], ...extra };
    };
    const choose = (values) => ({ options: values.map((value) => ({ value, label: value })) });
    const mapFields = (base, extra = () => ({})) => entries(get(js, base)).map(([key]) => ({
      ...field([...base, key], null, 'string', '', { removable: true }), label: key, ...extra(key),
    }));

    // Namespaces and PersistentVolumes belong to the cluster, so they have no namespace field.
    group('metadata', 'k8s.group.metadata', [
      field(['metadata', 'name'], 'k8s.field.name', 'string'),
      ...(['Namespace', 'PersistentVolume', 'ClusterRole', 'ClusterRoleBinding'].includes(kind) ? [] : [field(['metadata', 'namespace'], 'k8s.field.namespace', 'string')]),
    ]);
    const keyValues = (id, labelKey, addKey, path) => group(id, labelKey, mapFields(path),
      adder('keyValue', path, addKey, [['key', 'key'], ['value', 'value']]));
    keyValues('labels', 'k8s.group.labels', 'k8s.group.addLabel', ['metadata', 'labels']);
    keyValues('annotations', 'k8s.group.annotations', 'k8s.group.addAnnotation', ['metadata', 'annotations']);
    if (!kind) return { kind: str(js.kind), groups };

    const pod = podInfo(js);
    if (pod) {
      workloadForm();
      // Labels and annotations of the Pods themselves (a bare Pod has only the ones above).
      if (pod.path.length > 1) {
        const meta = [...pod.path.slice(0, -1), 'metadata'];
        keyValues('podLabels', 'k8s.group.podLabels', 'k8s.group.addLabel', [...meta, 'labels']);
        keyValues('podAnnotations', 'k8s.group.podAnnotations', 'k8s.group.addAnnotation', [...meta, 'annotations']);
      }
    }
    else if (kind === 'Service') {
      group('spec', 'k8s.group.spec', [select(['spec', 'type'], 'k8s.field.type', ['', 'ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName'])]);
      group('selector', 'k8s.group.selector', mapFields(['spec', 'selector']),
        adder('selector', ['spec', 'selector'], 'k8s.group.addSelector', [['key', 'key'], ['value', 'value']]));
      const fields = arr(get(js, ['spec', 'ports'])).flatMap((_, i) => {
        const base = ['spec', 'ports', i];
        return [
          field([...base, 'port'], 'k8s.field.port', 'number', '', { removable: true }),
          field([...base, 'targetPort'], 'k8s.field.targetPort', 'string'),
          field([...base, 'name'], 'k8s.field.portName', 'string'),
          select([...base, 'protocol'], 'k8s.field.protocol', ['', 'TCP', 'UDP', 'SCTP']),
        ];
      });
      group('ports', 'k8s.group.ports', fields, adder('servicePort', ['spec', 'ports'], 'k8s.group.addPort',
        [['port', 'port', 'number'], ['targetPort', 'targetPort'], ['name', 'portName']]));
    } else if (kind === 'ConfigMap' || kind === 'Secret') {
      dataForm();
    } else if (kind === 'Ingress') {
      ingressForm();
    } else if (kind === 'Route') {
      group('spec', 'k8s.group.spec', [
        field(['spec', 'host'], 'k8s.field.host', 'string'),
        field(['spec', 'to', 'name'], 'k8s.field.routeService', 'string'),
        field(['spec', 'port', 'targetPort'], 'k8s.field.targetPort', 'string'),
        select(['spec', 'tls', 'termination'], 'k8s.field.termination', ['', 'edge', 'passthrough', 'reencrypt']),
      ]);
    } else if (kind === 'Role' || kind === 'ClusterRole') {
      roleForm();
    } else if (BINDING_KINDS.includes(kind)) {
      bindingForm();
    } else if (kind === 'ServiceAccount') {
      group('spec', 'k8s.group.spec', [field(['automountServiceAccountToken'], 'k8s.field.automountToken', 'boolean', true)]);
      group('pullSecrets', 'k8s.group.pullSecrets',
        arr(js.imagePullSecrets).map((_, n) => field(['imagePullSecrets', n, 'name'], 'k8s.field.secretName', 'string', '', { removable: true })),
        adder('pullSecret', ['imagePullSecrets'], 'k8s.group.addPullSecret', [['name', 'secretName']]));
      // Creates a Role (or ClusterRole) and the binding that gives it to this account.
      group('grant', 'k8s.group.grant', [], adder('grant', ['grant'], 'k8s.group.grant', [
        ['level', 'accessLevel', 'select', { options: ['', ...ACCESS_LEVELS].map((value) => ({ value, labelKey: `k8s.field.level_${value || 'custom'}` })) }],
        ['scope', 'grantScope', 'select', { options: [{ value: 'namespace', labelKey: 'k8s.field.scopeNamespace' }, { value: 'cluster', labelKey: 'k8s.field.scopeCluster' }] }],
        ['resources', 'resources', 'checks', { ...choose(resourcesFor('ClusterRole')), value: [] }],
        ['verbs', 'verbs', 'checks', { ...choose(VERBS), value: ['get', 'list', 'watch'], presets: true }],
      ]));
    } else if (kind === 'Namespace') {
      group('spec', 'k8s.group.spec', [select(['metadata', 'labels', 'pod-security.kubernetes.io/enforce'], 'k8s.field.podSecurity', ['', ...POD_SECURITY])]);
    } else if (kind === 'HorizontalPodAutoscaler') {
      autoscalerForm();
    } else if (kind === 'NetworkPolicy') {
      networkForm();
    } else if (kind === 'PodDisruptionBudget') {
      group('spec', 'k8s.group.spec', [
        field(['spec', 'minAvailable'], 'k8s.field.minAvailable', 'string'),
        field(['spec', 'maxUnavailable'], 'k8s.field.maxUnavailable', 'string'),
      ]);
      group('selector', 'k8s.group.podSelector', mapFields(['spec', 'selector', 'matchLabels']),
        adder('selector', ['spec', 'selector', 'matchLabels'], 'k8s.group.addSelector', [['key', 'key'], ['value', 'value']]));
    } else if (kind === 'ResourceQuota') {
      group('spec', 'k8s.group.quota', mapFields(['spec', 'hard']),
        adder('keyValue', ['spec', 'hard'], 'k8s.group.addQuota', [['key', 'key'], ['value', 'value']]));
    } else if (kind === 'LimitRange') {
      arr(get(js, ['spec', 'limits'])).forEach((raw, i) => {
        const base = ['spec', 'limits', i];
        const of = (name, resource) => field([...base, name, resource], `k8s.field.${name}${resource === 'cpu' ? 'Cpu' : 'Memory'}`, 'string');
        group(`limit-${i}`, 'k8s.group.limit', [
          select([...base, 'type'], 'k8s.field.type', LIMIT_TYPES),
          ...['defaultRequest', 'default', 'min', 'max'].flatMap((name) => [of(name, 'cpu'), of(name, 'memory')]),
        ], undefined, str(map(raw).type) ?? `#${i}`);
      });
    } else if (kind === 'PersistentVolume') {
      const source = VOLUME_SOURCES.find((name) => get(js, ['spec', name]) !== undefined) ?? '';
      const chooser = { path: ['spec', 'volumeSource'], labelKey: 'k8s.field.volumeSource', label: 'volumeSource', type: 'select', value: source };
      chooser.options = [...new Set(['', ...Object.keys(SOURCE_TEMPLATES), source])];
      group('spec', 'k8s.group.spec', [
        field(['spec', 'capacity', 'storage'], 'k8s.field.storage', 'string'),
        select(['spec', 'accessModes', 0], 'k8s.field.accessMode', ACCESS_MODES),
        select(['spec', 'persistentVolumeReclaimPolicy'], 'k8s.field.reclaimPolicy', ['', ...RECLAIM_POLICIES]),
        select(['spec', 'volumeMode'], 'k8s.field.volumeMode', ['', 'Filesystem', 'Block']),
        field(['spec', 'storageClassName'], 'k8s.field.storageClassName', 'string'),
      ]);
      const of = (key, labelKey, type = 'string') => field(['spec', source, ...key], `k8s.field.${labelKey}`, type);
      const inputs = {
        nfs: [of(['server'], 'nfsServer'), of(['path'], 'volumePath'), of(['readOnly'], 'readOnly', 'boolean')],
        hostPath: [of(['path'], 'volumePath'), select(['spec', 'hostPath', 'type'], 'k8s.field.hostPathType', ['', 'DirectoryOrCreate', 'Directory', 'FileOrCreate', 'File'])],
        local: [of(['path'], 'volumePath'), field(['spec', 'nodeAffinity', 'required', 'nodeSelectorTerms', 0, 'matchExpressions', 0, 'values', 0], 'k8s.field.nodeName', 'string')],
        csi: [of(['driver'], 'csiDriver'), of(['volumeHandle'], 'csiHandle'), of(['fsType'], 'fsType')],
        iscsi: [of(['targetPortal'], 'targetPortal'), of(['iqn'], 'iqn'), of(['lun'], 'lun', 'number'), of(['fsType'], 'fsType')],
        fc: [of(['targetWWNs', 0], 'targetWWN'), of(['lun'], 'lun', 'number'), of(['fsType'], 'fsType')],
      }[source] ?? [];
      group('source', 'k8s.group.volumeSource', [chooser, ...inputs], undefined, source || undefined);
    } else {
      group('spec', 'k8s.group.spec', [
        field(['spec', 'storageClassName'], 'k8s.field.storageClassName', 'string'),
        select(['spec', 'accessModes', 0], 'k8s.field.accessMode', ACCESS_MODES),
        field(['spec', 'resources', 'requests', 'storage'], 'k8s.field.storage', 'string'),
        field(['spec', 'volumeName'], 'k8s.field.volumeName', 'string'),
      ]);
    }
    return { kind, groups };

    function autoscalerForm() {
      group('spec', 'k8s.group.spec', [
        select(['spec', 'scaleTargetRef', 'kind'], 'k8s.field.scaleKind', SCALE_TARGETS),
        field(['spec', 'scaleTargetRef', 'name'], 'k8s.field.scaleName', 'string'),
        field(['spec', 'minReplicas'], 'k8s.field.minReplicas', 'number'),
        field(['spec', 'maxReplicas'], 'k8s.field.maxReplicas', 'number'),
      ]);
      const metrics = arr(get(js, ['spec', 'metrics'])).flatMap((raw, i) => {
        if (map(raw).type !== 'Resource') return [];
        const base = ['spec', 'metrics', i, 'resource'];
        return [
          field([...base, 'name'], 'k8s.field.metric', 'string', '', { removable: true }),
          field([...base, 'target', 'averageUtilization'], 'k8s.field.utilization', 'number'),
        ];
      });
      group('metrics', 'k8s.group.metrics', metrics, adder('metric', ['spec', 'metrics'], 'k8s.group.addMetric', [
        ['resource', 'metric', 'select', choose(['cpu', 'memory'])], ['utilization', 'utilization', 'number'],
      ]));
    }

    function networkForm() {
      group('selector', 'k8s.group.podSelector', mapFields(['spec', 'podSelector', 'matchLabels']),
        adder('selector', ['spec', 'podSelector', 'matchLabels'], 'k8s.group.addSelector', [['key', 'key'], ['value', 'value']]));
      group('spec', 'k8s.group.spec', [checks(['spec', 'policyTypes'], 'k8s.field.policyTypes', POLICY_TYPES)]);
      const peerText = (peer) => {
        const p = map(peer);
        if (isMap(p.ipBlock)) return str(p.ipBlock.cidr) ?? 'ipBlock';
        return ['namespaceSelector', 'podSelector'].filter((k) => isMap(p[k]))
          .map((k) => `${k === 'podSelector' ? 'pods' : 'namespaces'}(${selectorText(map(p[k]).matchLabels) || '*'})`).join(' ');
      };
      for (const [list, side, labelKey] of [['ingress', 'from', 'k8s.group.ingressRule'], ['egress', 'to', 'k8s.group.egressRule']]) {
        arr(get(js, ['spec', list])).forEach((raw, i) => {
          const rule = map(raw);
          const ports = arr(rule.ports).flatMap((_, n) => [
            field(['spec', list, i, 'ports', n, 'port'], 'k8s.field.port', 'string', '', { removable: true }),
            select(['spec', list, i, 'ports', n, 'protocol'], 'k8s.field.protocol', ['', 'TCP', 'UDP', 'SCTP']),
          ]);
          const title = clip(arr(rule[side]).map(peerText).join(', ') || '*', 60);
          group(`${list}-${i}`, labelKey, ports, undefined, title);
          groups.at(-1).remove = ['spec', list, i];
        });
      }
      group('netRules', 'k8s.group.netRules', [], adder('netRule', ['spec'], 'k8s.group.addNetRule', [
        ['direction', 'direction', 'select', { options: ['ingress', 'egress'].map((value) => ({ value, labelKey: `k8s.field.dir_${value}` })) }],
        ['peer', 'peer', 'select', { options: NET_PEERS.map((value) => ({ value, labelKey: `k8s.field.peer_${value}` })) }],
        ['value', 'peerValue'], ['port', 'port', 'number'],
      ]));
    }

    function roleForm() {
      group('permissions', 'k8s.group.permissions', [], adder('permission', ['rules'], 'k8s.group.addPermission', [
        ['resources', 'resources', 'checks', { ...choose(resourcesFor(kind)), value: [] }],
        ['verbs', 'verbs', 'checks', { ...choose(VERBS), value: ['get', 'list', 'watch'], presets: true }],
      ]));
      arr(js.rules).forEach((raw, i) => {
        const rule = map(raw);
        const urls = arr(rule.nonResourceURLs).map((v) => str(v) ?? '');
        const title = clip((urls.length ? urls : arr(rule.resources).map((v) => str(v) ?? '')).join(', ') || `#${i}`, 60);
        group(`permission-${i}`, 'k8s.group.permission', [
          checks(['rules', i, 'verbs'], 'k8s.field.verbs', VERBS, { removable: true, presets: true }),
          ...(urls.length ? [] : [checks(['rules', i, 'resources'], 'k8s.field.resources', resourcesFor(kind))]),
        ], undefined, title);
      });
    }

    function bindingForm() {
      const cluster = kind === 'ClusterRoleBinding';
      group('spec', 'k8s.group.roleRef', [
        select(['roleRef', 'kind'], 'k8s.field.roleKind', cluster ? ['ClusterRole'] : ['Role', 'ClusterRole']),
        field(['roleRef', 'name'], 'k8s.field.roleName', 'string'),
      ]);
      const fields = arr(js.subjects).flatMap((raw, i) => {
        const base = ['subjects', i];
        return [
          select([...base, 'kind'], 'k8s.field.subjectKind', ['ServiceAccount', 'User', 'Group']),
          field([...base, 'name'], 'k8s.field.name', 'string', '', { removable: true }),
          ...(map(raw).kind === 'ServiceAccount' ? [field([...base, 'namespace'], 'k8s.field.namespace', 'string')] : []),
        ];
      });
      group('subjects', 'k8s.group.subjects', fields, adder('subject', ['subjects'], 'k8s.group.addSubject', [
        ['kind', 'subjectKind', 'select', choose(['ServiceAccount', 'User', 'Group'])],
        ['name', 'name'], ['namespace', 'namespace'],
      ]));
    }

    function workloadForm() {
      const settings = [];
      if (kind === 'Deployment' || kind === 'StatefulSet') settings.push(field(['spec', 'replicas'], 'k8s.field.replicas', 'number'));
      if (kind === 'StatefulSet') settings.push(field(['spec', 'serviceName'], 'k8s.field.serviceName', 'string'));
      if (kind === 'Deployment') settings.push(select(['spec', 'strategy', 'type'], 'k8s.field.strategy', ['', 'RollingUpdate', 'Recreate']));
      if (kind === 'DaemonSet') {
        settings.push(select(['spec', 'updateStrategy', 'type'], 'k8s.field.strategy', ['', 'RollingUpdate', 'OnDelete']));
        settings.push(field(['spec', 'minReadySeconds'], 'k8s.field.minReadySeconds', 'number'));
        settings.push(field([...pod.path, 'hostNetwork'], 'k8s.field.hostNetwork', 'boolean'));
      }
      if (['Deployment', 'StatefulSet', 'DaemonSet'].includes(kind)) settings.push(field(['spec', 'revisionHistoryLimit'], 'k8s.field.revisionHistoryLimit', 'number'));
      if (kind === 'CronJob') {
        settings.push(field(['spec', 'schedule'], 'k8s.field.schedule', 'string'));
        settings.push(field(['spec', 'timeZone'], 'k8s.field.timeZone', 'string'));
        settings.push(select(['spec', 'concurrencyPolicy'], 'k8s.field.concurrencyPolicy', ['', 'Allow', 'Forbid', 'Replace']));
        settings.push(field(['spec', 'successfulJobsHistoryLimit'], 'k8s.field.successfulJobsHistoryLimit', 'number'));
        settings.push(field(['spec', 'failedJobsHistoryLimit'], 'k8s.field.failedJobsHistoryLimit', 'number'));
        settings.push(field(['spec', 'startingDeadlineSeconds'], 'k8s.field.startingDeadlineSeconds', 'number'));
        settings.push(field(['spec', 'suspend'], 'k8s.field.suspend', 'boolean'));
      }
      if (kind === 'Job' || kind === 'CronJob') {
        const jobBase = kind === 'Job' ? ['spec'] : ['spec', 'jobTemplate', 'spec'];
        for (const key of ['backoffLimit', 'completions', 'parallelism', 'activeDeadlineSeconds', 'ttlSecondsAfterFinished']) {
          settings.push(field([...jobBase, key], `k8s.field.${key}`, 'number'));
        }
        settings.push(select([...pod.path, 'restartPolicy'], 'k8s.field.restartPolicy', ['OnFailure', 'Never']));
      }
      settings.push(field([...pod.path, 'serviceAccountName'], 'k8s.field.serviceAccountName', 'string'));
      settings.push(field([...pod.path, 'terminationGracePeriodSeconds'], 'k8s.field.terminationGracePeriodSeconds', 'number'));
      settings.push(field([...pod.path, 'securityContext', 'runAsNonRoot'], 'k8s.field.runAsNonRoot', 'boolean'));
      group('spec', 'k8s.group.spec', settings);
      group('nodeSelector', 'k8s.group.nodeSelector', mapFields([...pod.path, 'nodeSelector']),
        adder('keyValue', [...pod.path, 'nodeSelector'], 'k8s.group.addNodeSelector', [['key', 'key'], ['value', 'value']]));
      const tolerations = arr(pod.spec.tolerations).flatMap((_, i) => {
        const base = [...pod.path, 'tolerations', i];
        return [
          field([...base, 'key'], 'k8s.field.key', 'string', '', { removable: true }),
          select([...base, 'operator'], 'k8s.field.operator', ['', 'Equal', 'Exists']),
          field([...base, 'value'], 'k8s.field.value', 'string'),
          select([...base, 'effect'], 'k8s.field.effect', ['', ...EFFECTS]),
        ];
      });
      group('tolerations', 'k8s.group.tolerations', tolerations, adder('toleration', [...pod.path, 'tolerations'], 'k8s.group.addToleration', [
        ['key', 'key'], ['operator', 'operator', 'select', choose(['Equal', 'Exists'])], ['value', 'value'], ['effect', 'effect', 'select', choose(EFFECTS)],
      ]));
      group('containers', 'k8s.group.containers', [], {
        ...adder('container', [...pod.path, 'containers'], 'k8s.group.addContainer', [['target', 'containerKind'], ['name', 'name'], ['image', 'image']]),
        inputs: [
          { name: 'target', labelKey: 'k8s.field.containerKind', type: 'select', options: [{ value: 'containers', labelKey: 'k8s.field.appContainer' }, { value: 'initContainers', labelKey: 'k8s.field.initContainer' }] },
          { name: 'name', labelKey: 'k8s.field.name', type: 'string' },
          { name: 'image', labelKey: 'k8s.field.image', type: 'string' },
        ],
      });

      for (const { c, path, init } of containersOf(pod)) {
        const i = path.at(-1);
        const id = init ? `init-${i}` : String(i);
        const title = `${str(c.name) ?? `#${i}`}${init ? ' (init)' : ''}`;
        const fields = [
          // Removing the name field removes the whole container.
          field([...path, 'name'], 'k8s.field.name', 'string', '', { removable: true }),
          field([...path, 'image'], 'k8s.field.image', 'string'),
          select([...path, 'imagePullPolicy'], 'k8s.field.imagePullPolicy', ['', 'Always', 'IfNotPresent', 'Never']),
        ];
        for (const key of ['command', 'args']) {
          const list = arr(c[key]);
          if (list.some((v) => String(str(v)).includes('\n'))) {
            // Multi-line items cannot share one line-based box.
            list.forEach((_, j) => fields.push({ ...field([...path, key, j], null, 'text'), label: `${key}[${j}]` }));
          } else {
            fields.push({ path: [...path, key], labelKey: `k8s.field.${key}`, label: key, type: 'text', value: list.map((v) => str(v) ?? '').join('\n') });
          }
        }
        for (const [section, resource, labelKey] of [['requests', 'cpu', 'requestsCpu'], ['requests', 'memory', 'requestsMemory'], ['limits', 'cpu', 'limitsCpu'], ['limits', 'memory', 'limitsMemory']]) {
          fields.push(field([...path, 'resources', section, resource], `k8s.field.${labelKey}`, 'string'));
        }
        const gpu = Object.keys(map(get(c, ['resources', 'limits']))).find((key) => GPU_KEY.test(key))
          ?? Object.keys(map(get(c, ['resources', 'requests']))).find((key) => GPU_KEY.test(key)) ?? '';
        fields.push({ path: [...path, 'resources', 'gpuType'], labelKey: 'k8s.field.gpuType', label: 'gpuType', type: 'select', value: gpu, options: [...new Set(['', ...GPU_RESOURCES, gpu])] });
        if (gpu) fields.push(field([...path, 'resources', 'limits', gpu], 'k8s.field.gpuCount', 'number'));
        for (const [key, fallback] of [['runAsNonRoot', get(pod.spec, ['securityContext', 'runAsNonRoot'])], ['allowPrivilegeEscalation', true], ['readOnlyRootFilesystem', false], ['privileged', false]]) {
          fields.push(field([...path, 'securityContext', key], `k8s.field.${key}`, 'boolean', fallback));
        }
        group(`container-${id}`, init ? 'k8s.group.initContainer' : 'k8s.group.container', fields, undefined, title);

        const ports = arr(c.ports).flatMap((_, j) => [
          field([...path, 'ports', j, 'containerPort'], 'k8s.field.containerPort', 'number', '', { removable: true }),
          field([...path, 'ports', j, 'name'], 'k8s.field.portName', 'string'),
        ]);
        group(`ports-${id}`, 'k8s.group.ports', ports, adder('port', [...path, 'ports'], 'k8s.group.addPort',
          [['containerPort', 'containerPort', 'number'], ['name', 'portName']]), title);

        const env = arr(c.env).flatMap((raw, j) => {
          const entry = map(raw);
          const name = str(entry.name) ?? `#${j}`;
          const base = [...path, 'env', j];
          const source = entries(entry.valueFrom)[0];
          if (!source) return [{ ...field([...base, 'value'], null, 'string', '', { removable: true }), label: name }];
          const [type, ref] = source;
          return entries(ref).filter(([, v]) => typeof v === 'string').map(([key], n) => ({
            ...field([...base, 'valueFrom', type, key], null, 'string', '', { removable: n === 0 }),
            label: `${name} ← ${type}.${key}`,
          }));
        });
        group(`env-${id}`, 'k8s.group.env', env, adder('env', [...path, 'env'], 'k8s.group.addEnv',
          [['name', 'name'], ['value', 'value']]), title);
      }
    }

    function dataForm() {
      const secret = kind === 'Secret';
      if (secret) group('spec', 'k8s.group.spec', [select(['type'], 'k8s.field.secretType', Object.keys(SECRET_TYPES))]);
      const data = mapFields(['data'], (key) => {
        if (!secret) return {};
        const raw = str(map(js.data)[key]) ?? '';
        const decoded = decodeBase64(raw);
        // Invalid base64 is shown as is so it can be retyped; binary content stays hidden.
        const value = decoded.text ?? (decoded.valid ? '' : raw);
        const extra = { secret: true, value, type: value.includes('\n') ? 'text' : 'string' };
        if (decoded.valid && decoded.text === null) extra.label = `${key} (binary)`;
        return extra;
      });
      const inputs = [['key', 'key'], ['value', 'value', 'text']];
      group('data', secret ? 'k8s.group.secretData' : 'k8s.group.data', data, adder('data', ['data'], 'k8s.group.addData', inputs));
      // A Secret can also take plain text, so both places are always offered.
      if (secret) {
        group('stringData', 'k8s.group.stringData', mapFields(['stringData'], () => ({ secret: true })),
          adder('data', ['stringData'], 'k8s.group.addStringData', inputs));
      }
    }

    function ingressForm() {
      group('spec', 'k8s.group.spec', [field(['spec', 'ingressClassName'], 'k8s.field.ingressClassName', 'string')]);
      const backendInputs = [['path', 'path'], ['service', 'backendService'], ['port', 'backendPort']];
      group('rules', 'k8s.group.rules', [], adder('ingressRule', ['spec', 'rules'], 'k8s.group.addRule', [['host', 'host'], ...backendInputs]));
      arr(get(js, ['spec', 'rules'])).forEach((rule, i) => {
        const base = ['spec', 'rules', i];
        const fields = [field([...base, 'host'], 'k8s.field.host', 'string')];
        arr(map(map(rule).http).paths).forEach((entry, j) => {
          const path = [...base, 'http', 'paths', j];
          const port = map(get(entry, ['backend', 'service', 'port']));
          fields.push(
            field([...path, 'path'], 'k8s.field.path', 'string', '', { removable: true }),
            select([...path, 'pathType'], 'k8s.field.pathType', ['Prefix', 'Exact', 'ImplementationSpecific']),
            field([...path, 'backend', 'service', 'name'], 'k8s.field.backendService', 'string'),
            port.name !== undefined
              ? field([...path, 'backend', 'service', 'port', 'name'], 'k8s.field.backendPort', 'string')
              : field([...path, 'backend', 'service', 'port', 'number'], 'k8s.field.backendPort', 'number'),
          );
        });
        group(`rule-${i}`, 'k8s.group.rule', fields, adder('ingressPath', [...base, 'http', 'paths'], 'k8s.group.addPath', backendInputs), str(map(rule).host) ?? `#${i}`);
      });
    }
  }

  // ----- editing -----

  function open(text, docIndex) {
    const state = load(text);
    if (state.tooLarge) fail('k8s.err.tooLarge', { limit: MAX_LENGTH / 1024 });
    const doc = state.docs[docIndex];
    if (!doc) fail('k8s.err.noDocument');
    if (doc.errors.length || doc.aliasProblem) fail('k8s.err.broken', { line: lineAt(state, doc.offset + (doc.errors[0]?.offset ?? 0)) });
    return { state, doc, body: state.text.slice(doc.segment.bodyStart, doc.segment.bodyEnd) };
  }

  const finish = (state, text) => state.bom + (state.eol === '\n' ? text : text.replace(/\n/g, state.eol));

  function replaceBody({ state, doc }, body) {
    return finish(state, state.text.slice(0, doc.segment.bodyStart) + body + state.text.slice(doc.segment.bodyEnd));
  }

  /** Re-serialises one document, keeping its indentation style. */
  function serialize({ doc, body }) {
    const indent = /^[^\s#-][^\n]*:[ \t]*(?:#.*)?\n(?:[ \t]*(?:#.*)?\n)*( +)[^\s#-]/m.exec(body)?.[1].length
      ?? /^( +)[^\s#]/m.exec(body)?.[1].length ?? 2;
    const flush = /^( *)[^\s#-][^\n]*:[ \t]*(?:#.*)?\n(?:[ \t]*(?:#.*)?\n)*\1- /m.test(body);
    let output;
    try {
      output = doc.yaml.toString({
        lineWidth: 0,
        indent: Math.min(Math.max(indent, 1), 8),
        indentSeq: !flush,
        flowCollectionPadding: !/:[ \t]+[[{][^\s\]}]/.test(body),
      });
    } catch {
      fail('k8s.err.rewrite');
    }
    const parsed = parseBody(output);
    if (parsed.errors.length) fail('k8s.err.rewrite');
    output = alignComments(body, output, parsed);
    // Keep the original trailing blank lines (or the missing final newline).
    return output.trimEnd() + body.slice(body.trimEnd().length);
  }

  /** The serializer collapses the spaces before trailing comments; put them back. */
  function alignComments(before, after, parsed) {
    const collapse = (line) => line.replace(/[ \t]+#/, ' #');
    const originals = new Map(before.split('\n').filter((l) => /[ \t]{2}#|\t#/.test(l)).map((l) => [collapse(l), l]));
    if (!originals.size || parsed.js === undefined) return after;
    const restored = after.split('\n').map((l) => originals.get(l) ?? l).join('\n');
    // Never let this touch data, e.g. a "#" inside a block scalar.
    return sameData(parseBody(restored).yaml, parsed.js) ? restored : after;
  }

  const quoteIfAmbiguous = (scalar) => {
    if (typeof scalar.value === 'string' && !scalar.value.includes('\n') && AMBIGUOUS.test(scalar.value)
      && scalar.type !== 'QUOTE_SINGLE') scalar.type = 'QUOTE_DOUBLE';
  };

  function createNode(yamlDoc, value) {
    const node = yamlDoc.createNode(value, { aliasDuplicateObjects: false });
    if (YAML.isScalar(node)) quoteIfAmbiguous(node);
    else YAML.visit(node, { Scalar: (_, scalar) => quoteIfAmbiguous(scalar) });
    return node;
  }

  const newKey = (key) => {
    const scalar = new YAML.Scalar(String(key));
    quoteIfAmbiguous(scalar);
    return scalar;
  };

  const childOf = (node, key) => (YAML.isMap(node) ? findPair(node, key)?.value : YAML.isSeq(node) ? node.items[key] : undefined);

  const isEmpty = (node) => node === undefined || node === null || (YAML.isScalar(node) && (node.value === null));

  function attach(parent, key, node, path) {
    if (YAML.isSeq(parent)) {
      if (!Number.isInteger(key) || key < 0 || key > parent.items.length) fail('k8s.err.path', { path: dotted(path) });
      parent.items[key] = node;
      return;
    }
    const pair = findPair(parent, key);
    if (pair) pair.value = node;
    else parent.items.push(new YAML.Pair(newKey(key), node));
  }

  function keepComments(from, to) {
    if (!from || typeof from !== 'object') return;
    if (from.comment) to.comment = from.comment;
    if (from.commentBefore) to.commentBefore = from.commentBefore;
    if (from.spaceBefore) to.spaceBefore = true;
    if (from.anchor) to.anchor = from.anchor;
  }

  /** Walks to the parent of path[-1], creating missing maps and lists. */
  function ensureParent(yamlDoc, path) {
    if (isEmpty(yamlDoc.contents)) yamlDoc.contents = new YAML.YAMLMap(yamlDoc.schema);
    let node = yamlDoc.contents;
    for (let i = 0; i < path.length - 1; i++) {
      if (YAML.isAlias(node)) fail('k8s.err.alias', { path: dotted(path) });
      if (!YAML.isCollection(node)) fail('k8s.err.path', { path: dotted(path) });
      let child = childOf(node, path[i]);
      if (isEmpty(child)) {
        const created = typeof path[i + 1] === 'number' ? new YAML.YAMLSeq(yamlDoc.schema) : new YAML.YAMLMap(yamlDoc.schema);
        keepComments(child, created);
        attach(node, path[i], created, path);
        child = created;
      }
      if (YAML.isAlias(child)) fail('k8s.err.alias', { path: dotted(path) });
      if (!YAML.isCollection(child)) fail('k8s.err.path', { path: dotted(path) });
      if (child.items.length === 0) child.flow = false;
      node = child;
    }
    return node;
  }

  function coerce(js, path, value) {
    const last = path.at(-1);
    const inStringMap = path.slice(0, -1).some((k) => STRING_MAPS.has(k));
    const envValue = last === 'value' && path.at(-3) === 'env';
    if (Array.isArray(value) && ((path[0] === 'rules' && ['verbs', 'resources', 'apiGroups'].includes(last)) || last === 'policyTypes')) return { value: value.map(String), remove: false };
    if (last === 'value' && path.at(-3) === 'tolerations') return { value: String(value ?? ''), remove: value === '' || value === null, skipIfMissing: true };
    const commandItem = typeof last === 'number' && ['command', 'args'].includes(path.at(-2));
    if (inStringMap || envValue || commandItem) {
      const text = String(value ?? '');
      return { value: knownKind(js) === 'Secret' && path[0] === 'data' && path.length === 2 ? encodeBase64(text) : text, remove: false };
    }
    if (last === 'command' || last === 'args') {
      const list = Array.isArray(value) ? value.map(String) : String(value ?? '').split('\n').filter((l) => l !== '');
      return { value: list, remove: list.length === 0 };
    }
    const optional = OPTIONAL_KEYS.has(last) || (typeof last === 'number' && path.at(-2) === 'accessModes');
    if (value === '' || value === null || value === undefined) return { value: '', remove: optional, skipIfMissing: true };
    // "targetPort" and "port.targetPort" may name a port; "type" is never numeric.
    if (NUMBER_KEYS.has(last) && !(last === 'port' && path.at(-2) === 'spec')) {
      const text = String(value).trim();
      if (/^-?\d{1,15}$/.test(text)) return { value: Number(text), remove: false };
      if (!['targetPort', 'minAvailable', 'maxUnavailable'].includes(last)) fail('k8s.err.number', { value: clip(value) });
      return { value: text, remove: false };
    }
    // Plain numbers stay unquoted for quantities such as "cpu: 2".
    if (path.includes('resources') && /^\d{1,15}$/.test(String(value))) return { value: Number(value), remove: false };
    if (BOOLEAN_KEYS.has(last)) {
      if (value === true || value === 'true') return { value: true, remove: false };
      if (value === false || value === 'false') return { value: false, remove: false };
      fail('k8s.err.boolean', { value: clip(value) });
    }
    return { value: String(value), remove: false };
  }

  /** Replaces only the characters of an existing one-line scalar, when that gives the same result. */
  function splice(opened, node, value) {
    const { body } = opened;
    if (!node.range || node.range[1] <= node.range[0] || String(node.type).startsWith('BLOCK')) return null;
    if (typeof value === 'string' && value.includes('\n')) return null;
    if (body.slice(node.range[0], node.range[1]).includes('\n')) return null;
    const quoted = node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE';
    let token;
    if (typeof value !== 'string') token = String(value);
    else {
      const type = quoted ? node.type : AMBIGUOUS.test(value) ? 'QUOTE_DOUBLE' : 'PLAIN';
      token = YAML.stringify(value, { lineWidth: 0, defaultStringType: type }).replace(/\n$/, '');
    }
    if (token.includes('\n')) return null;
    const next = body.slice(0, node.range[0]) + token + body.slice(node.range[1]);
    const parsed = parseBody(next);
    if (parsed.errors.length || parsed.js === undefined) return null;
    return { next, parsed };
  }

  const plainSet = (text, docIndex, path, value) => setValue(text, docIndex, path, value, { special: false });

  function setValue(text, docIndex, path, value, { special = true } = {}) {
    const opened = open(text, docIndex);
    const { doc } = opened;
    if (!Array.isArray(path) || !path.length) fail('k8s.err.path', { path: '' });
    if (knownKind(doc.js) === 'PersistentVolume' && path.join('.') === 'spec.volumeSource') return changeSource(text, opened, value);
    if (special && knownKind(doc.js) === 'Secret' && path.join('.') === 'type') return changeSecretType(text, docIndex, value);
    if (special && path.at(-1) === 'gpuType' && path.at(-2) === 'resources') return changeGpu(text, docIndex, path.slice(0, -1), String(value ?? ''));
    if (special && GPU_KEY.test(String(path.at(-1))) && path.at(-2) === 'limits') return setGpuCount(text, docIndex, path, value);
    if (special && ['Role', 'ClusterRole'].includes(knownKind(doc.js)) && path[0] === 'rules' && path[2] === 'resources' && Array.isArray(value)) {
      return setRuleResources(text, docIndex, path[1], value);
    }
    if (special && BINDING_KINDS.includes(knownKind(doc.js)) && path[0] === 'subjects' && path[2] === 'kind') return setSubjectKind(text, docIndex, path[1], String(value ?? ''));
    const result = coerce(doc.js, path, value);

    let existing = doc.yaml.contents;
    for (const key of path) {
      if (YAML.isAlias(existing)) fail('k8s.err.alias', { path: dotted(path) });
      existing = childOf(existing, key);
      if (existing === undefined) break;
    }
    if (result.remove) return existing === undefined ? text : removeAt(text, docIndex, path, true);
    if (existing === undefined && result.skipIfMissing) return text;
    if (YAML.isAlias(existing)) fail('k8s.err.alias', { path: dotted(path) });
    if (YAML.isCollection(existing) && !Array.isArray(result.value)) fail('k8s.err.path', { path: dotted(path) });

    if (YAML.isScalar(existing) && !Array.isArray(result.value)) {
      if (existing.value === result.value) return text;
      const spliced = splice(opened, existing, result.value);
      if (spliced) {
        // The splice must change exactly this value and nothing else.
        const check = parseBody(opened.body).yaml;
        let node = check.contents;
        for (const key of path) node = childOf(node, key);
        node.value = result.value;
        if (sameData(check, spliced.parsed.js)) return replaceBody(opened, spliced.next);
      }
    }

    const parent = ensureParent(doc.yaml, path);
    const key = path.at(-1);
    if (YAML.isScalar(existing) && !Array.isArray(result.value)) {
      existing.value = result.value;
      delete existing.format;
      delete existing.minFractionDigits;
      if (typeof result.value !== 'string') existing.type = 'PLAIN';
      else if (result.value.includes('\n')) existing.type = 'BLOCK_LITERAL';
      else {
        if (String(existing.type).startsWith('BLOCK')) existing.type = 'PLAIN';
        quoteIfAmbiguous(existing);
      }
    } else {
      const node = createNode(doc.yaml, result.value);
      keepComments(existing, node);
      if (YAML.isSeq(node) && (YAML.isSeq(existing) ? existing.flow : ['command', 'args', 'verbs', 'resources', 'apiGroups'].includes(key))) node.flow = true;
      if (YAML.isMap(parent) || YAML.isSeq(parent)) attach(parent, key, node, path);
      else fail('k8s.err.path', { path: dotted(path) });
    }
    return replaceBody(opened, serialize(opened));
  }

  /** Replaces the storage of a PersistentVolume with another kind of source. */
  function changeSource(text, opened, name) {
    const { doc } = opened;
    if (name !== '' && !Object.hasOwn(SOURCE_TEMPLATES, name)) return text;
    const spec = doc.yaml.get('spec', true);
    if (!YAML.isMap(spec)) fail('k8s.err.path', { path: 'spec' });
    if (name !== '' && spec.has(name)) return text;
    if (name === '' && !VOLUME_SOURCES.some((source) => spec.has(source))) return text;
    for (const source of VOLUME_SOURCES) spec.delete(source);
    // "not set": the storage is removed and the checks ask for one.
    if (name === '') {
      spec.delete('nodeAffinity');
      return replaceBody(opened, serialize(opened));
    }
    // The node rule belongs to local volumes only.
    if (name !== 'local') spec.delete('nodeAffinity');
    attach(spec, name, createNode(doc.yaml, SOURCE_TEMPLATES[name]), ['spec', name]);
    if (name === 'local' && !spec.has('nodeAffinity')) attach(spec, 'nodeAffinity', createNode(doc.yaml, LOCAL_AFFINITY), ['spec', 'nodeAffinity']);
    return replaceBody(opened, serialize(opened));
  }

  /**
   * Changes a Secret's type and makes its data fit: placeholders of the old type go away and the keys
   * the new type needs appear. Values someone typed are never removed.
   */
  function changeSecretType(text, docIndex, type) {
    const before = load(text).docs[docIndex].js;
    if ((str(before.type) ?? 'Opaque') === type) return text;
    const placeholders = new Set(Object.values(SECRET_PLACEHOLDERS).flatMap((entry) => Object.entries(entry).map(([k, v]) => `${k}\n${v}`)));
    const wanted = type === 'Opaque' ? {} : SECRET_PLACEHOLDERS[type] ?? {};
    let out = plainSet(text, docIndex, ['type'], type);
    for (const [key, value] of entries(before.data)) {
      const decoded = decodeBase64(str(value) ?? '').text;
      if (!Object.hasOwn(wanted, key) && placeholders.has(`${key}\n${decoded}`)) out = removeAt(out, docIndex, ['data', key], true);
    }
    for (const [key, value] of Object.entries(wanted)) {
      const now = load(out).docs[docIndex].js;
      if (!Object.hasOwn(map(now.data), key) && !Object.hasOwn(map(now.stringData), key)) out = plainSet(out, docIndex, ['data', key], value);
    }
    if (type === 'kubernetes.io/service-account-token' && !map(map(before.metadata).annotations)[SERVICE_ACCOUNT_ANNOTATION]) {
      out = plainSet(out, docIndex, ['metadata', 'annotations', SERVICE_ACCOUNT_ANNOTATION], 'default');
    }
    return out;
  }

  const listsOf = (text, docIndex, path) => map(get(load(text).docs[docIndex].js, path));

  /** Chooses the GPU of a container: one device by default, keeping the count when only the type changes. */
  function changeGpu(text, docIndex, resources, name) {
    if (name && !GPU_KEY.test(name)) return text;
    const current = listsOf(text, docIndex, resources);
    const present = [...new Set([...Object.keys(map(current.limits)), ...Object.keys(map(current.requests))])].filter((key) => GPU_KEY.test(key));
    if (name && present.length === 1 && present[0] === name) return text;
    const count = present.map((key) => map(current.limits)[key] ?? map(current.requests)[key]).find((v) => v !== undefined) ?? 1;
    let out = text;
    for (const key of present) {
      for (const section of ['limits', 'requests']) {
        if (Object.hasOwn(map(listsOf(out, docIndex, resources)[section]), key)) out = removeAt(out, docIndex, [...resources, section, key], true);
      }
    }
    return name ? plainSet(out, docIndex, [...resources, 'limits', name], String(count)) : out;
  }

  /** A GPU count is set in limits; a request for the same device has to follow it. */
  function setGpuCount(text, docIndex, path, value) {
    const name = path.at(-1);
    let out = plainSet(text, docIndex, path, value);
    const requests = [...path.slice(0, -2), 'requests'];
    if (value !== '' && Object.hasOwn(listsOf(out, docIndex, requests), name)) out = plainSet(out, docIndex, [...requests, name], value);
    return out;
  }

  /** Chosen resources decide the API groups; groups of resources this editor does not know are kept. */
  function setRuleResources(text, docIndex, i, resources) {
    const rule = map(get(load(text).docs[docIndex].js, ['rules', i]));
    const known = resources.map(groupOf).filter((group) => group !== null);
    const unknown = resources.some((resource) => groupOf(resource) === null);
    const groups = [...new Set([...(unknown ? arr(rule.apiGroups) : []), ...known])];
    let out = plainSet(text, docIndex, ['rules', i, 'resources'], resources);
    if (groups.length && !arr(rule.apiGroups).includes('*')) out = plainSet(out, docIndex, ['rules', i, 'apiGroups'], groups);
    return out;
  }

  /** Users and Groups carry the RBAC API group; ServiceAccounts carry a namespace instead. */
  function setSubjectKind(text, docIndex, i, kind) {
    const base = ['subjects', i];
    let out = plainSet(text, docIndex, [...base, 'kind'], kind);
    const drop = (key) => {
      if (Object.hasOwn(map(get(load(out).docs[docIndex].js, base)), key)) out = removeAt(out, docIndex, [...base, key], true);
    };
    if (kind === 'ServiceAccount') {
      drop('apiGroup');
      if (load(out).docs[docIndex].js.kind === 'ClusterRoleBinding') out = plainSet(out, docIndex, [...base, 'namespace'], 'default');
    } else {
      drop('namespace');
      out = plainSet(out, docIndex, [...base, 'apiGroup'], RBAC_GROUP);
    }
    return out;
  }

  /**
   * Gives the ServiceAccount of document `docIndex` permissions. With `level` (admin, edit or view)
   * only a binding to that built-in ClusterRole is added; otherwise a new role and its binding.
   */
  function grant(text, docIndex, { level = '', resources = [], verbs = [], scope = 'namespace' }) {
    const state = load(text);
    const account = map(state.docs[docIndex]?.js);
    const name = str(map(account.metadata).name);
    if (account.kind !== 'ServiceAccount' || !name) fail('k8s.err.required', { name: 'ServiceAccount name' });
    if (level && !ACCESS_LEVELS.includes(level)) fail('k8s.err.required', { name: 'level' });
    const cluster = scope === 'cluster';
    if (!level) {
      if (!resources.length) fail('k8s.err.required', { name: 'resources' });
      if (!verbs.length) fail('k8s.err.required', { name: 'verbs' });
      if (!cluster && resources.some(isClusterResource)) fail('k8s.err.clusterOnly', { resource: resources.find(isClusterResource) });
    }
    const namespace = str(map(account.metadata).namespace);
    const roleKind = cluster ? 'ClusterRole' : 'Role';
    const bindingKind = cluster ? 'ClusterRoleBinding' : 'RoleBinding';
    const used = new Set(state.docs.map(identity).map((d) => `${d.kind}/${d.name}`));
    const free = (kind, wanted) => {
      let candidate = wanted;
      for (let i = 2; used.has(`${kind}/${candidate}`); i++) candidate = `${wanted}-${i}`;
      return candidate;
    };
    const roleName = level || free(roleKind, `${name}-role`);
    const meta = (objectName) => ({ name: objectName, ...(!cluster && namespace ? { namespace } : {}) });
    // What the file already gives this account in the same scope.
    const docs = state.docs.filter((d) => isMap(d.js));
    const subjectIs = (s_) => map(s_).kind === 'ServiceAccount' && str(map(s_).name) === name
      && (str(map(s_).namespace) ?? namespace ?? 'default') === (namespace ?? 'default');
    const held = docs.filter((d) => knownKind(d.js) === bindingKind
      && (cluster || str(map(d.js.metadata).namespace) === namespace) && arr(d.js.subjects).some(subjectIs));
    if (level) {
      if (held.some((d) => map(d.js.roleRef).kind === 'ClusterRole' && map(d.js.roleRef).name === level)) fail('k8s.err.alreadyGranted');
    } else {
      const roleOf = (binding) => docs.find((d) => d.js.kind === map(binding.js.roleRef).kind && knownKind(d.js)
        && str(map(d.js.metadata).name) === str(map(binding.js.roleRef).name));
      const rules = held.flatMap((binding) => arr(map(roleOf(binding)?.js).rules));
      if (!missingRules(rules, rulesFor(resources, verbs)).length) fail('k8s.err.alreadyGranted');
      // A role that only this account holds is extended instead of adding another pair.
      const own = held.map((binding) => ({ binding, role: roleOf(binding) })).find(({ binding, role }) => role && role.js.kind === roleKind
        && arr(binding.js.subjects).length === 1
        && docs.filter((d) => BINDING_KINDS.includes(knownKind(d.js)) && map(d.js.roleRef).kind === roleKind && map(d.js.roleRef).name === role.js.metadata.name).length === 1);
      if (own) return addItem(text, own.role.index, { type: 'permission', path: ['rules'] }, { resources, verbs });
    }
    const objects = [
      { apiVersion: API_VERSIONS[roleKind], kind: roleKind, metadata: meta(roleName), rules: rulesFor(resources, verbs) },
      {
        apiVersion: API_VERSIONS[bindingKind], kind: bindingKind, metadata: meta(free(bindingKind, `${name}-${level || 'binding'}`)),
        subjects: [{ kind: 'ServiceAccount', name, ...(cluster || namespace ? { namespace: namespace ?? 'default' } : {}) }],
        // The built-in roles are ClusterRoles; a RoleBinding limits them to its namespace.
        roleRef: { apiGroup: RBAC_GROUP, kind: level ? 'ClusterRole' : roleKind, name: roleName },
      },
    ];
    if (level) objects.shift();
    const added = objects.map((object) => {
      const yamlDoc = new YAML.Document();
      yamlDoc.contents = createNode(yamlDoc, object);
      // Short lists read better on one line.
      YAML.visit(yamlDoc, { Pair: (_, pair) => { if (['apiGroups', 'resources', 'verbs'].includes(keyText(pair.key)) && YAML.isSeq(pair.value)) pair.value.flow = true; } });
      return yamlDoc.toString({ lineWidth: 0, flowCollectionPadding: false });
    });
    const base = state.text.trimEnd();
    return finish(state, `${base}\n---\n${added.join('---\n')}`);
  }

  function sameData(yamlDoc, js) {
    try {
      return JSON.stringify(yamlDoc.toJS({ maxAliasCount: MAX_ALIASES })) === JSON.stringify(js);
    } catch {
      return false;
    }
  }

  /** Removing the identifying field of a list entry removes the entry. */
  function entryPath(path) {
    for (let i = path.length - 2; i >= 0; i--) {
      if (typeof path[i + 1] !== 'number') continue;
      const list = path[i];
      const rest = path.slice(i + 2);
      if (!rest.length) return path;
      if (list === 'env' && (rest[0] === 'value' || rest[0] === 'valueFrom')) return path.slice(0, i + 2);
      if (list === 'ports' && rest.length === 1 && (rest[0] === 'containerPort' || rest[0] === 'port')) return path.slice(0, i + 2);
      if (list === 'paths' && rest.length === 1 && rest[0] === 'path') return path.slice(0, i + 2);
      if (list === 'tolerations' && rest.length === 1 && rest[0] === 'key') return path.slice(0, i + 2);
      if (list === 'metrics' && rest.join('.') === 'resource.name') return path.slice(0, i + 2);
      if (list === 'subjects' && rest.length === 1 && rest[0] === 'name') return path.slice(0, i + 2);
      if (list === 'rules' && i === 0 && rest.length === 1 && rest[0] === 'verbs') return path.slice(0, i + 2);
      if ((list === 'containers' || list === 'initContainers') && rest.length === 1 && rest[0] === 'name') return path.slice(0, i + 2);
    }
    return path;
  }

  function removeAt(text, docIndex, path, exact = false) {
    const opened = open(text, docIndex);
    const { doc } = opened;
    if (!Array.isArray(path) || !path.length) fail('k8s.err.path', { path: '' });
    // "(not set)" in a form arrives here for these choosers, which are not plain keys.
    if (exact !== true) {
      if (knownKind(doc.js) === 'PersistentVolume' && path.join('.') === 'spec.volumeSource') return changeSource(text, opened, '');
      if (knownKind(doc.js) === 'Secret' && path.join('.') === 'type') return changeSecretType(text, docIndex, 'Opaque');
      if (path.at(-1) === 'gpuType' && path.at(-2) === 'resources') return changeGpu(text, docIndex, path.slice(0, -1), '');
      if (GPU_KEY.test(String(path.at(-1))) && path.at(-2) === 'limits') return changeGpu(text, docIndex, path.slice(0, -2), '');
    }
    const target = exact === true ? path : entryPath(path);
    const chain = [doc.yaml.contents];
    for (const key of target) {
      const node = chain.at(-1);
      if (YAML.isAlias(node)) fail('k8s.err.alias', { path: dotted(path) });
      const child = childOf(node, key);
      if (child === undefined) return text;
      chain.push(child);
    }
    for (let depth = target.length - 1; depth >= 0; depth--) {
      const parent = chain[depth];
      const key = target[depth];
      if (YAML.isSeq(parent)) parent.items.splice(key, 1);
      else parent.items.splice(parent.items.indexOf(findPair(parent, key)), 1);
      // Drop containers that became empty and mean nothing when empty.
      if (parent.items.length || depth === 0) break;
      const name = target[depth - 1];
      const emptyPathEntry = typeof name === 'number' && target[depth - 2] === 'paths';
      const http = name === 'http';
      if (!(PRUNABLE.has(name) || http || emptyPathEntry)) break;
    }
    return replaceBody(opened, serialize(opened));
  }

  function addItem(text, docIndex, add, values = {}) {
    // This one adds two objects rather than an entry of this one.
    if (add.type === 'grant') return grant(text, docIndex, values);
    const opened = open(text, docIndex);
    const { doc } = opened;
    const value = (name) => String(values[name] ?? '').trim();
    const required = (name) => value(name) || fail('k8s.err.required', { name });
    const port = (name) => {
      const raw = required(name);
      if (!/^\d+$/.test(raw) || !isPort(Number(raw))) fail('k8s.err.port', { value: clip(raw) });
      return Number(raw);
    };
    const portOrName = (name) => (/^\d+$/.test(required(name)) ? port(name) : value(name));
    const path = [...add.path];

    const current = (at) => {
      let node = doc.yaml.contents;
      for (const key of at) {
        if (YAML.isAlias(node)) fail('k8s.err.alias', { path: dotted(at) });
        node = childOf(node, key);
        if (node === undefined) break;
      }
      return node;
    };
    const list = (at) => arr(get(doc.js, at)).map(map);
    const append = (at, item) => {
      const parent = ensureParent(doc.yaml, [...at, 0]);
      if (!YAML.isSeq(parent)) fail('k8s.err.path', { path: dotted(at) });
      parent.items.push(createNode(doc.yaml, item));
    };
    const unique = (at, key, wanted) => {
      if (list(at).some((item) => str(item[key]) === String(wanted))) fail('k8s.err.duplicate', { name: clip(wanted) });
    };
    const backend = () => {
      const wanted = portOrName('port');
      return {
        path: value('path') || '/', pathType: 'Prefix',
        backend: { service: { name: required('service'), port: typeof wanted === 'number' ? { number: wanted } : { name: wanted } } },
      };
    };

    switch (add.type) {
      case 'env': {
        const name = required('name');
        unique(path, 'name', name);
        append(path, { name, value: String(values.value ?? '') });
        break;
      }
      case 'port': {
        const containerPort = port('containerPort');
        unique(path, 'containerPort', containerPort);
        if (value('name')) unique(path, 'name', value('name'));
        append(path, value('name') ? { name: value('name'), containerPort } : { containerPort });
        break;
      }
      case 'servicePort': {
        const number = port('port');
        unique(path, 'port', number);
        const existing = list(path);
        const item = { port: number };
        if (value('targetPort')) item.targetPort = portOrName('targetPort');
        let name = value('name');
        if (!name && existing.length) name = `port-${number}`;
        if (name) {
          unique(path, 'name', name);
          // Several ports require every one of them to be named.
          existing.forEach((p, i) => {
            if (!p.name && isPort(p.port)) {
              const entry = childOf(current(path), i);
              if (YAML.isMap(entry)) entry.items.unshift(new YAML.Pair(newKey('name'), createNode(doc.yaml, `port-${p.port}`)));
            }
          });
        }
        append(path, name ? { name, ...item } : item);
        break;
      }
      case 'data':
      case 'keyValue':
      case 'selector': {
        const key = required('key');
        const at = [...path, key];
        if (current(at) !== undefined) fail('k8s.err.duplicate', { name: clip(key) });
        const parent = ensureParent(doc.yaml, at);
        if (!YAML.isMap(parent)) fail('k8s.err.path', { path: dotted(path) });
        const raw = String(values.value ?? '');
        attach(parent, key, createNode(doc.yaml, coerce(doc.js, at, raw).value), at);
        break;
      }
      case 'container': {
        const name = required('name');
        if (name.length > 63 || !DNS_LABEL.test(name)) fail('k8s.err.name', { kind: 'container', name: clip(name) });
        const parentPath = path.slice(0, -1);
        const target = values.target === 'initContainers' ? 'initContainers' : 'containers';
        unique([...parentPath, 'containers'], 'name', name);
        unique([...parentPath, 'initContainers'], 'name', name);
        append([...parentPath, target], {
          name, image: required('image'),
          resources: { requests: { cpu: '100m', memory: '128Mi' }, limits: { memory: '256Mi' } },
          securityContext: { allowPrivilegeEscalation: false },
        });
        break;
      }
      case 'pullSecret':
        unique(path, 'name', required('name'));
        append(path, { name: required('name') });
        break;
      case 'permission': {
        const chosen = (name) => (arr(values[name]).length ? arr(values[name]).map(String) : fail('k8s.err.required', { name }));
        const existing = list(path);
        // Only what is not allowed yet is written.
        const rules = missingRules(existing, rulesFor(chosen('resources'), chosen('verbs')));
        if (!rules.length) fail('k8s.err.alreadyGranted');
        const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
        const flow = (items) => Object.assign(createNode(doc.yaml, items), { flow: true });
        for (const rule of rules) {
          // Extend a rule of the same API group when only one of resources or verbs differs.
          const at = existing.findIndex((r) => !r.resourceNames && !r.nonResourceURLs && same(arr(r.apiGroups), rule.apiGroups)
            && (same(arr(r.verbs), rule.verbs) || same(arr(r.resources), rule.resources)));
          if (at < 0) {
            append(path, rule);
            for (const pair of current(path).items.at(-1).items) pair.value.flow = true;
            continue;
          }
          const target = existing[at];
          const key = same(arr(target.verbs), rule.verbs) ? 'resources' : 'verbs';
          const merged = [...new Set([...arr(target[key]), ...rule[key]])];
          const pair = findPair(current([...path, at]), key);
          const node = flow(merged);
          keepComments(pair.value, node);
          pair.value = node;
          existing[at] = { ...target, [key]: merged };
        }
        break;
      }
      case 'subject': {
        const kind = value('kind') || 'ServiceAccount';
        const name = required('name');
        const cluster = knownKind(doc.js) === 'ClusterRoleBinding';
        if (list(path).some((s_) => str(s_.kind) === kind && str(s_.name) === name && (str(s_.namespace) ?? '') === value('namespace'))) fail('k8s.err.duplicate', { name: clip(name) });
        const namespace = value('namespace') || (cluster ? 'default' : '');
        append(path, kind === 'ServiceAccount' ? { kind, name, ...(namespace ? { namespace } : {}) } : { kind, name, apiGroup: RBAC_GROUP });
        break;
      }
      case 'toleration': {
        const operator = value('operator') || 'Equal';
        const entry = {};
        if (value('key')) entry.key = value('key');
        else if (operator !== 'Exists') fail('k8s.err.required', { name: 'key' });
        entry.operator = operator;
        if (operator !== 'Exists' && value('value')) entry.value = value('value');
        if (value('effect')) entry.effect = value('effect');
        const written = (item) => JSON.stringify([item.key ?? '', item.operator ?? 'Equal', item.value ?? '', item.effect ?? '']);
        if (list(path).some((item) => written(item) === written(entry))) fail('k8s.err.duplicate', { name: clip(entry.key ?? operator) });
        append(path, entry);
        break;
      }
      case 'metric': {
        const resource = value('resource') || 'cpu';
        const raw = required('utilization');
        if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1) fail('k8s.err.number', { value: clip(raw) });
        if (list(path).some((m) => map(m.resource).name === resource)) fail('k8s.err.duplicate', { name: resource });
        append(path, { type: 'Resource', resource: { name: resource, target: { type: 'Utilization', averageUtilization: Number(raw) } } });
        break;
      }
      case 'netRule': {
        const direction = value('direction') === 'egress' ? 'egress' : 'ingress';
        const peer = value('peer') || 'pods';
        const side = direction === 'egress' ? 'to' : 'from';
        const given = value('value');
        let source = null;
        let ports = value('port') ? [{ protocol: 'TCP', port: port('port') }] : [];
        if (peer === 'pods') {
          const at = given.indexOf('=');
          if (given && (at < 1 || !LABEL_VALUE.test(given.slice(at + 1)))) fail('k8s.err.peerLabel', { value: clip(given) });
          source = { podSelector: given ? { matchLabels: { [given.slice(0, at)]: given.slice(at + 1) } } : {} };
        } else if (peer === 'namespace') {
          source = { namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': required('value') } } };
        } else if (peer === 'cidr') {
          if (!/^[0-9a-fA-F:.]+\/\d{1,3}$/.test(required('value'))) fail('k8s.err.cidr', { value: clip(given) });
          source = { ipBlock: { cidr: given } };
        } else if (peer === 'dns') {
          if (direction !== 'egress') fail('k8s.err.dnsDirection');
          source = { namespaceSelector: {} };
          ports = [{ protocol: 'UDP', port: 53 }, { protocol: 'TCP', port: 53 }];
        }
        const rule = { ...(source ? { [side]: [source] } : {}), ...(ports.length ? { ports } : {}) };
        const written = JSON.stringify(rule);
        if (arr(get(doc.js, ['spec', direction])).some((item) => JSON.stringify(item) === written)) fail('k8s.err.duplicate', { name: direction });
        // Without policyTypes the lists decide; with it, the direction has to be named.
        const types = get(doc.js, ['spec', 'policyTypes']);
        const type = direction === 'egress' ? 'Egress' : 'Ingress';
        if (Array.isArray(types) && !types.includes(type)) {
          append(['spec', 'policyTypes'], type);
          const items = current(['spec', 'policyTypes']).items;
          items.at(-1).type = items[0].type; // quoted like its neighbours
        }
        append(['spec', direction], rule);
        current(['spec', direction]).flow = false;
        break;
      }
      case 'ingressRule': {
        const rule = { http: { paths: [backend()] } };
        append(path, value('host') ? { host: value('host'), ...rule } : rule);
        break;
      }
      case 'ingressPath':
        append(path, backend());
        break;
      default:
        fail('k8s.err.path', { path: dotted(path) });
    }
    return replaceBody(opened, serialize(opened));
  }

  function addDocument(text, kind, { name } = {}) {
    const state = load(text);
    if (state.tooLarge) fail('k8s.err.tooLarge', { limit: MAX_LENGTH / 1024 });
    let chosen = name;
    if (!chosen) {
      const used = new Set(state.docs.map(identity).filter((d) => d.kind === kind).map((d) => d.name));
      chosen = 'app';
      for (let i = 2; used.has(chosen); i++) chosen = `app-${i}`;
    }
    const added = template(kind, { name: chosen });
    const base = state.text.trimEnd();
    if (!base) return finish(state, added);
    const separator = !state.docs.length || /(^|\n)---[ \t]*$/.test(base) ? '\n' : '\n---\n';
    const out = finish(state, base + separator + added);
    if (BINDING_KINDS.includes(kind)) return connectBinding(out, state, kind);
    return WORKLOAD_FOLLOWERS.includes(kind) ? connectWorkload(out, state, kind) : out;
  }

  /** A new autoscaler, disruption budget or network policy applies to the workload the file already has. */
  function connectWorkload(text, before, kind) {
    const wanted = kind === 'NetworkPolicy' ? ['Deployment', 'StatefulSet', 'DaemonSet'] : SCALE_TARGETS;
    const found = before.docs.find((d) => isMap(d.js) && wanted.includes(knownKind(d.js)) && str(map(d.js.metadata).name));
    if (!found) return text;
    const index = load(text).docs.length - 1;
    let out = text;
    const set = (path, value) => { out = plainSet(out, index, path, value); };
    const namespace = str(map(found.js.metadata).namespace);
    if (namespace) set(['metadata', 'namespace'], namespace);
    if (kind === 'HorizontalPodAutoscaler') {
      set(['spec', 'scaleTargetRef', 'kind'], found.js.kind);
      set(['spec', 'scaleTargetRef', 'name'], str(found.js.metadata.name));
      return out;
    }
    const pod = podInfo(found.js);
    const labels = entries(map(map(found.js.spec).selector).matchLabels);
    const chosen = labels.find(([key]) => key === 'app.kubernetes.io/name') ?? labels[0];
    if (chosen) {
      const base = kind === 'NetworkPolicy' ? ['spec', 'podSelector', 'matchLabels'] : ['spec', 'selector', 'matchLabels'];
      set([...base, chosen[0]], str(chosen[1]));
      if (chosen[0] !== 'app.kubernetes.io/name') out = removeAt(out, index, [...base, 'app.kubernetes.io/name'], true);
    }
    const port = containersOf(pod).flatMap((c) => arr(c.c.ports)).map((p) => map(p).containerPort).find(isPort);
    if (kind === 'NetworkPolicy' && port) set(['spec', 'ingress', 0, 'ports', 0, 'port'], port);
    return out;
  }

  /** A new binding points at the ServiceAccount and role the file already has. */
  function connectBinding(text, before, kind) {
    const index = load(text).docs.length - 1;
    const first = (wanted) => before.docs.find((d) => isMap(d.js) && knownKind(d.js) === wanted && str(map(d.js.metadata).name));
    const account = first('ServiceAccount');
    const role = (kind === 'RoleBinding' ? first('Role') : null) ?? first('ClusterRole');
    let out = text;
    const set = (path, value) => { out = plainSet(out, index, path, value); };
    if (account) {
      set(['subjects', 0, 'name'], str(account.js.metadata.name));
      const namespace = str(account.js.metadata.namespace);
      if (namespace) set(['subjects', 0, 'namespace'], namespace);
    }
    if (role) {
      set(['roleRef', 'kind'], role.js.kind);
      set(['roleRef', 'name'], str(role.js.metadata.name));
    }
    // A RoleBinding works in one namespace: that of its Role, otherwise of the account.
    const home = str(map(role?.js?.kind === 'Role' ? role.js.metadata : account?.js?.metadata).namespace);
    if (kind === 'RoleBinding' && home) set(['metadata', 'namespace'], home);
    return out;
  }

  function removeDocument(text, docIndex) {
    const state = load(text);
    if (state.tooLarge) fail('k8s.err.tooLarge', { limit: MAX_LENGTH / 1024 });
    const doc = state.docs[docIndex];
    if (!doc) fail('k8s.err.noDocument');
    const { start, end } = doc.segment;
    let before = state.text.slice(0, start);
    let after = state.text.slice(end);
    if (!before.trim()) after = after.replace(/^---[ \t]*\n/, '');
    else if (after && !/^---([ \t]|\n|$)/.test(after) && !/(^|\n)\.\.\.[ \t]*\n$/.test(before)) after = `---\n${after}`;
    if (!after && before && !before.endsWith('\n')) before += '\n';
    return finish(state, before + after);
  }

  // ----- summary -----

  function summary(text) {
    const state = load(text);
    const idx = index(state);
    const objects = [];
    const links = [];
    const linked = new Set();
    const link = (from, to, type, label) => {
      const key = JSON.stringify([from, to, type, label]);
      if (!linked.has(key) && links.length < 1000) links.push({ from, to, type, label });
      linked.add(key);
    };

    for (const doc of state.docs) {
      const id = identity(doc);
      const lines = [];
      objects.push({ doc: doc.index, kind: id.kind, name: id.name, lines });
      const kind = knownKind(doc.js);
      if (!kind) continue;
      const js = doc.js;
      const spec = map(js.spec);
      const push = (line) => {
        if (lines.length < 50) lines.push(line);
      };
      if (id.namespace) push(`namespace: ${clip(id.namespace)}`);
      const pod = podInfo(js);

      if (kind === 'Namespace') push(`pod-security: ${clip(map(map(doc.js.metadata).labels)['pod-security.kubernetes.io/enforce'] ?? '-')}`);
      if (kind === 'HorizontalPodAutoscaler') {
        const target = map(spec.scaleTargetRef);
        push(`replicas: ${clip(spec.minReplicas ?? 1)}–${clip(spec.maxReplicas ?? '?')}`);
        if (str(target.name)) link(doc.index, idx.find(str(target.kind), str(target.name), id.namespace)?.doc ?? null, 'uses', `${clip(target.kind)}/${clip(target.name)}`);
      }
      if (kind === 'NetworkPolicy' || kind === 'PodDisruptionBudget') {
        const labels = map(map(kind === 'NetworkPolicy' ? spec.podSelector : spec.selector).matchLabels);
        if (kind === 'PodDisruptionBudget') push(spec.maxUnavailable !== undefined ? `maxUnavailable: ${clip(spec.maxUnavailable)}` : `minAvailable: ${clip(spec.minAvailable ?? '-')}`);
        else push(`ingress rules: ${arr(spec.ingress).length} · egress rules: ${arr(spec.egress).length}`);
        if (entries(labels).length) {
          const label = clip(selectorText(labels));
          const matched = idx.select(labels, id.namespace);
          if (!matched.length) link(doc.index, null, 'applies', label);
          for (const w of matched) link(doc.index, w.doc, 'applies', label);
        }
      }
      if (kind === 'ResourceQuota') for (const [key, value] of entries(spec.hard)) push(`${clip(key)}: ${clip(value)}`);
      if (kind === 'LimitRange') for (const limit of arr(spec.limits).map(map)) push(`${clip(limit.type)}: default ${clip(selectorText(limit.default)) || '-'}`);
      if (kind === 'ServiceAccount') push(`automountServiceAccountToken: ${clip(doc.js.automountServiceAccountToken ?? true)}`);
      if (kind === 'Role' || kind === 'ClusterRole') {
        for (const rule of arr(js.rules).map(map)) push(clip(`${arr(rule.verbs).map(str).join(',')}: ${arr(rule.resources ?? rule.nonResourceURLs).map(str).join(', ')}`, 120));
      }
      if (BINDING_KINDS.includes(kind)) {
        const role = map(js.roleRef);
        for (const subject of arr(js.subjects).map(map)) push(`${clip(subject.kind)} ${clip(subject.name)} → ${clip(role.kind)} ${clip(role.name)}`);
        if (str(role.name) && !DEFAULT_CLUSTER_ROLES.includes(str(role.name))) {
          link(doc.index, idx.find(str(role.kind), str(role.name), id.namespace)?.doc ?? null, 'uses', `${clip(role.kind)}/${clip(role.name)}`);
        }
        for (const subject of arr(js.subjects).map(map)) {
          if (subject.kind !== 'ServiceAccount' || !str(subject.name) || subject.name === 'default') continue;
          link(doc.index, idx.find('ServiceAccount', str(subject.name), str(subject.namespace) ?? id.namespace)?.doc ?? null, 'uses', `ServiceAccount/${clip(subject.name)}`);
        }
      }
      if (kind === 'PersistentVolume') push(`${clip(get(spec, ['capacity', 'storage']) ?? '?')} · ${clip(arr(spec.accessModes)[0] ?? '?')}`);
      if (kind === 'PersistentVolumeClaim' && str(spec.volumeName)) {
        link(doc.index, idx.find('PersistentVolume', str(spec.volumeName), null)?.doc ?? null, 'uses', `PersistentVolume/${clip(spec.volumeName)}`);
      }
      if (pod) {
        if (kind === 'Deployment' || kind === 'StatefulSet') push(`replicas: ${clip(spec.replicas ?? 1)}`);
        if (kind === 'CronJob') push(`schedule: ${clip(spec.schedule)}`);
        for (const { c, init } of containersOf(pod)) {
          const ports = arr(c.ports).map((p) => clip(map(p).containerPort)).join(', ');
          push(`${init ? 'init ' : ''}${clip(c.name ?? '?')}: ${clip(c.image ?? '?')}${ports ? ` [${ports}]` : ''}`);
        }
        for (const ref of references(pod)) {
          link(doc.index, idx.find(ref.kind, ref.name, id.namespace)?.doc ?? null, 'uses', `${ref.kind}/${clip(ref.name)}`);
        }
        if (kind === 'StatefulSet' && str(spec.serviceName)) {
          link(doc.index, idx.find('Service', str(spec.serviceName), id.namespace)?.doc ?? null, 'uses', `Service/${clip(spec.serviceName)}`);
        }
      } else if (kind === 'Service') {
        push(`type: ${clip(spec.type ?? 'ClusterIP')}`);
        for (const p of arr(spec.ports).map(map)) push(`port ${clip(p.port)} → ${clip(p.targetPort ?? p.port)}`);
        if (entries(spec.selector).length) {
          const label = clip(selectorText(spec.selector));
          push(`selector: ${label}`);
          const matched = idx.select(spec.selector, id.namespace);
          if (!matched.length) link(doc.index, null, 'selects', label);
          for (const w of matched) link(doc.index, w.doc, 'selects', label);
        }
      } else if (kind === 'ConfigMap' || kind === 'Secret') {
        if (kind === 'Secret') push(`type: ${clip(js.type ?? 'Opaque')}`);
        // Key names only: values may be sensitive.
        const keys = ['data', 'stringData', 'binaryData'].flatMap((f) => Object.keys(map(js[f])));
        push(`keys: ${clip(keys.join(', '), 200)}`);
      } else if (kind === 'Ingress') {
        const route = (backend, from) => {
          const service = map(map(backend).service);
          const name = str(service.name);
          if (!name) return;
          const label = `${from} → ${clip(name)}:${clip(map(service.port).number ?? map(service.port).name ?? '?')}`;
          push(label);
          link(doc.index, idx.find('Service', name, id.namespace)?.doc ?? null, 'routes', label);
        };
        if (spec.defaultBackend) route(spec.defaultBackend, '*');
        for (const rule of arr(spec.rules).map(map)) {
          for (const entry of arr(map(rule.http).paths).map(map)) route(entry.backend, clip(`${str(rule.host) ?? '*'}${str(entry.path) ?? ''}`));
        }
        for (const tls of arr(spec.tls).map(map)) {
          const name = str(tls.secretName);
          if (name) link(doc.index, idx.find('Secret', name, id.namespace)?.doc ?? null, 'uses', `Secret/${clip(name)}`);
        }
      } else if (kind === 'Route') {
        const name = str(map(spec.to).name);
        if (name) {
          const port = str(map(spec.port).targetPort);
          const label = `${clip(spec.host ?? '*')} → ${clip(name)}${port ? `:${clip(port)}` : ''}`;
          push(label);
          link(doc.index, idx.find('Service', name, id.namespace)?.doc ?? null, 'routes', label);
        }
        if (spec.tls) push(`tls: ${clip(map(spec.tls).termination)}`);
      } else if (kind === 'PersistentVolumeClaim') {
        push(`storage: ${clip(get(spec, ['resources', 'requests', 'storage']))}`);
        push(`accessModes: ${clip(arr(spec.accessModes).map((m) => str(m)).join(', '))}`);
      }
    }
    return { objects, links };
  }

  function images(text) {
    const state = load(text);
    const out = [];
    for (const doc of state.docs) {
      const pod = podInfo(doc.js);
      if (!pod) continue;
      for (const { c, path } of containersOf(pod)) {
        const ref = str(c.image);
        if (ref && out.length < 500) out.push({ ref, doc: doc.index, line: lineOf(state, doc, [...path, 'image']), container: str(c.name) });
      }
    }
    return out;
  }

  // ----- editing several objects at once -----

  const CLUSTER_SCOPED = ['PersistentVolume', 'Namespace', 'ClusterRole', 'ClusterRoleBinding'];
  const labelPlaces = (js) => {
    const places = [['metadata', 'labels']];
    const kind = knownKind(js);
    if (kind === 'Service') places.push(['spec', 'selector']);
    if (kind === 'PodDisruptionBudget') places.push(['spec', 'selector', 'matchLabels']);
    if (kind === 'NetworkPolicy') places.push(['spec', 'podSelector', 'matchLabels']);
    if (['Deployment', 'StatefulSet', 'DaemonSet', 'Job'].includes(kind)) places.push(['spec', 'selector', 'matchLabels'], ['spec', 'template', 'metadata', 'labels']);
    if (kind === 'CronJob') places.push(['spec', 'jobTemplate', 'metadata', 'labels'], ['spec', 'jobTemplate', 'spec', 'template', 'metadata', 'labels']);
    arr(get(js, ['spec', 'volumeClaimTemplates'])).forEach((_, n) => places.push(['spec', 'volumeClaimTemplates', n, 'metadata', 'labels']));
    return places;
  };
  // `only` is a list of document indexes; without it every object is meant.
  const knownDocs = (text, only = null) => load(text).docs
    .filter((d) => isMap(d.js) && knownKind(d.js) && (!only || only.includes(d.index)));

  /** What the objects of a file have in common, for the bulk editing form. */
  function shared(text, only = null) {
    const docs = knownDocs(text, only);
    const namespaced = docs.filter((d) => !CLUSTER_SCOPED.includes(knownKind(d.js)));
    const namespaces = [...new Set(namespaced.map((d) => str(map(d.js.metadata).namespace) ?? ''))];
    const labels = new Map();
    for (const doc of docs) {
      for (const place of labelPlaces(doc.js)) {
        for (const [key, value] of entries(get(doc.js, place))) {
          if (typeof value !== 'string' || isKindSpecificLabel(key)) continue;
          if (!labels.has(key)) labels.set(key, new Set());
          labels.get(key).add(value);
        }
      }
    }
    return { count: docs.length, namespaces, labels: [...labels].map(([key, values]) => ({ key, values: [...values] })) };
  }

  /** Sets (or with '' removes) the namespace of every namespaced object. */
  function setNamespaceAll(text, namespace, only = null) {
    if (namespace && (namespace.length > 63 || !DNS_LABEL.test(namespace))) fail('k8s.err.name', { kind: 'Namespace', name: clip(namespace) });
    const docs = knownDocs(text, only);
    const moved = new Set(docs.filter((d) => knownKind(d.js) === 'ServiceAccount').map((d) => str(map(d.js.metadata).name)));
    let out = docs.filter((d) => !CLUSTER_SCOPED.includes(knownKind(d.js)))
      .reduce((result, d) => setValue(result, d.index, ['metadata', 'namespace'], namespace), text);
    // Bindings that name a moved ServiceAccount with its namespace follow it.
    for (const doc of docs.filter((d) => BINDING_KINDS.includes(knownKind(d.js)))) {
      arr(doc.js.subjects).forEach((subject, n) => {
        if (map(subject).kind === 'ServiceAccount' && map(subject).namespace !== undefined && moved.has(str(subject.name)) && namespace) {
          out = setValue(out, doc.index, ['subjects', n, 'namespace'], namespace);
        }
      });
    }
    return out;
  }

  const labelValue = (value) => {
    if (!LABEL_VALUE.test(value)) fail('k8s.err.name', { kind: 'label', name: clip(value) });
    return value;
  };

  /** Changes a label value everywhere it is written, including selectors and Pod templates. */
  function renameLabelAll(text, key, from, to, only = null) {
    labelValue(to);
    let out = text;
    for (const doc of knownDocs(text, only)) {
      for (const place of labelPlaces(doc.js)) {
        if (map(get(doc.js, place))[key] === from) out = setValue(out, doc.index, [...place, key], to);
      }
    }
    return out;
  }

  /** Adds a label to every object and Pod template. Selectors are left alone. */
  function addLabelAll(text, key, value, only = null) {
    if (!key || key.length > 316 || isKindSpecificLabel(key)) fail('k8s.err.name', { kind: 'label', name: clip(key) });
    labelValue(value);
    let out = text;
    for (const doc of knownDocs(text, only)) {
      for (const place of labelPlaces(doc.js).filter((p) => p.at(-1) === 'labels' && !p.includes('volumeClaimTemplates'))) {
        out = setValue(out, doc.index, [...place, key], value);
      }
    }
    return out;
  }

  /** Only the chosen documents, with their comments, as a file of their own. */
  function extract(text, only) {
    const total = load(text).docs.length;
    let out = text;
    for (let index = total - 1; index >= 0; index--) if (!only.includes(index)) out = removeDocument(out, index);
    return out;
  }

  /** Every place an object names another one: [{ kind, name, path }] */
  function namedReferences(js) {
    const kind = knownKind(js);
    const found = [];
    const add = (target, name, path) => { if (str(name)) found.push({ kind: target, name: str(name), path }); };
    const pod = podInfo(js);
    if (pod) found.push(...references(pod).filter((r) => r.path.at(-1) !== 'projected'));
    const spec = map(js.spec);
    if (pod) add('ServiceAccount', pod.spec.serviceAccountName, [...pod.path, 'serviceAccountName']);
    if (kind === 'ServiceAccount') arr(js.imagePullSecrets).forEach((s, n) => add('Secret', map(s).name, ['imagePullSecrets', n, 'name']));
    if (kind === 'StatefulSet') add('Service', spec.serviceName, ['spec', 'serviceName']);
    if (kind === 'HorizontalPodAutoscaler') add(str(map(spec.scaleTargetRef).kind), map(spec.scaleTargetRef).name, ['spec', 'scaleTargetRef', 'name']);
    if (BINDING_KINDS.includes(kind)) {
      add(str(map(js.roleRef).kind), map(js.roleRef).name, ['roleRef', 'name']);
      arr(js.subjects).forEach((subject, n) => { if (map(subject).kind === 'ServiceAccount') add('ServiceAccount', map(subject).name, ['subjects', n, 'name']); });
    }
    if (kind === 'PersistentVolumeClaim') add('PersistentVolume', spec.volumeName, ['spec', 'volumeName']);
    if (kind === 'Route') {
      add('Service', map(spec.to).name, ['spec', 'to', 'name']);
      arr(spec.alternateBackends).forEach((b, n) => add('Service', map(b).name, ['spec', 'alternateBackends', n, 'name']));
    }
    if (kind === 'Ingress') {
      add('Service', map(map(spec.defaultBackend).service).name, ['spec', 'defaultBackend', 'service', 'name']);
      arr(spec.rules).forEach((rule, r) => arr(map(map(rule).http).paths).forEach((item, n) => {
        add('Service', map(map(map(item).backend).service).name, ['spec', 'rules', r, 'http', 'paths', n, 'backend', 'service', 'name']);
      }));
      arr(spec.tls).forEach((tls, n) => add('Secret', map(tls).secretName, ['spec', 'tls', n, 'secretName']));
    }
    return found;
  }

  /** Renames an object and every reference to it in the same file. */
  function renameObject(text, docIndex, name) {
    const target = load(text).docs[docIndex];
    const kind = target && isMap(target.js) ? knownKind(target.js) : null;
    const old = str(map(map(target?.js).metadata).name);
    if (!kind || !old) return setValue(text, docIndex, ['metadata', 'name'], name);
    if (!validName(kind, name)) fail('k8s.err.name', { kind, name: clip(name) });
    const namespace = str(map(target.js.metadata).namespace);
    let out = setValue(text, docIndex, ['metadata', 'name'], name);
    // Renaming a Namespace moves the objects that were in it.
    if (kind === 'Namespace') {
      out = knownDocs(text).filter((d) => str(map(d.js.metadata).namespace) === old)
        .reduce((result, d) => setValue(result, d.index, ['metadata', 'namespace'], name), out);
      for (const doc of knownDocs(text).filter((d) => BINDING_KINDS.includes(knownKind(d.js)))) {
        arr(doc.js.subjects).forEach((subject, n) => {
          if (str(map(subject).namespace) === old) out = setValue(out, doc.index, ['subjects', n, 'namespace'], name);
        });
      }
      return out;
    }
    for (const doc of knownDocs(text)) {
      const own = str(map(doc.js.metadata).namespace);
      if (namespace && own && namespace !== own) continue;
      for (const ref of namedReferences(doc.js)) {
        if (ref.kind === kind && ref.name === old) out = setValue(out, doc.index, ref.path, name);
      }
    }
    return out;
  }

  return {
    template,
    parse,
    validate,
    form,
    setValue,
    shared,
    setNamespaceAll,
    renameLabelAll,
    addLabelAll,
    renameObject,
    extract,
    removeAt: (text, docIndex, path) => removeAt(text, docIndex, path),
    addItem,
    addDocument,
    removeDocument,
    summary,
    images,
  };
}

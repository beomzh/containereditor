// Completion candidates for Kubernetes YAML at a cursor position. Works on half-written text,
// so the context comes from indentation rather than a YAML parser.

import { KINDS, SECRET_TYPES } from './k8s.js';
import { ANNOTATIONS, ANNOTATION_KEYS, annotationFits, labelFits } from './annotations.js';
import { COMMON_IMAGES, imageDetail } from './complete-dockerfile.js';
import { RBAC_GROUP, VERBS, DEFAULT_CLUSTER_ROLES, resourcesFor } from './rbac.js';

const API_VERSIONS = {
  Role: 'rbac.authorization.k8s.io/v1', ClusterRole: 'rbac.authorization.k8s.io/v1', RoleBinding: 'rbac.authorization.k8s.io/v1', ClusterRoleBinding: 'rbac.authorization.k8s.io/v1', DaemonSet: 'apps/v1',
  Deployment: 'apps/v1', StatefulSet: 'apps/v1', Job: 'batch/v1', CronJob: 'batch/v1', Service: 'v1',
  ConfigMap: 'v1', Secret: 'v1', Ingress: 'networking.k8s.io/v1', Route: 'route.openshift.io/v1', PersistentVolumeClaim: 'v1', PersistentVolume: 'v1', ServiceAccount: 'v1', Namespace: 'v1',
  HorizontalPodAutoscaler: 'autoscaling/v2', NetworkPolicy: 'networking.k8s.io/v1', PodDisruptionBudget: 'policy/v1', ResourceQuota: 'v1', LimitRange: 'v1',
};

// Schema helpers: o = object, list = list of objects, v = value with choices.
const o = (children) => ({ children });
const list = (children) => ({ children, list: true });
const v = (...values) => ({ values });
const x = (...examples) => ({ examples });
const ref = (kind) => ({ ref: kind });
const bool = v('true', 'false');
const leaf = {};

// Labels recommended by Kubernetes, plus the ones OpenShift consoles use.
const labels = o({
  'app.kubernetes.io/name': leaf, 'app.kubernetes.io/instance': leaf, 'app.kubernetes.io/version': leaf,
  'app.kubernetes.io/component': x('frontend', 'backend', 'database', 'cache'), 'app.kubernetes.io/part-of': leaf,
  'app.kubernetes.io/managed-by': x('Helm', 'Kustomize'), app: leaf, 'app.openshift.io/runtime': x('java', 'nodejs', 'python', 'golang', 'nginx'),
  environment: x('dev', 'staging', 'prod'), tier: x('frontend', 'backend'),
  'pod-security.kubernetes.io/enforce': v('privileged', 'baseline', 'restricted'),
});
const annotations = o(Object.fromEntries(ANNOTATION_KEYS.map((key) => [key, ANNOTATIONS[key].values ? x(...ANNOTATIONS[key].values.map((v) => JSON.stringify(v))) : leaf])));
const metadata = o({ name: leaf, namespace: leaf, labels, annotations });
const keyRef = (kind) => o({ name: ref(kind), key: leaf });
const resource = o({ cpu: x('100m', '250m', '500m', '1'), memory: x('128Mi', '256Mi', '512Mi', '1Gi') });
const gpuCount = x('1', '2', '4');
const limits = o({ ...resource.children, 'nvidia.com/gpu': gpuCount, 'amd.com/gpu': gpuCount, 'gpu.intel.com/i915': gpuCount });
const probe = o({
  httpGet: o({ path: x('/healthz', '/ready', '/'), port: { port: true } }), tcpSocket: o({ port: { port: true } }),
  exec: o({ command: leaf }), initialDelaySeconds: x('5', '10', '30'), periodSeconds: x('10', '30'),
  failureThreshold: x('3', '30'),
});
const securityContext = o({
  runAsNonRoot: bool, runAsUser: x('1000', '10001'), allowPrivilegeEscalation: bool, readOnlyRootFilesystem: bool,
  privileged: bool, capabilities: o({ drop: x('ALL') }),
});
const container = list({
  name: leaf, image: { image: true }, imagePullPolicy: v('IfNotPresent', 'Always', 'Never'),
  command: leaf, args: leaf, workingDir: x('/app'),
  ports: list({ name: x('http', 'https', 'metrics'), containerPort: { port: true }, protocol: v('TCP', 'UDP', 'SCTP') }),
  env: list({ name: leaf, value: leaf, valueFrom: o({ configMapKeyRef: keyRef('ConfigMap'), secretKeyRef: keyRef('Secret'), fieldRef: o({ fieldPath: x('metadata.name', 'metadata.namespace', 'status.podIP', 'spec.nodeName') }) }) }),
  envFrom: list({ configMapRef: o({ name: ref('ConfigMap') }), secretRef: o({ name: ref('Secret') }) }),
  resources: o({ requests: resource, limits }),
  volumeMounts: list({ name: leaf, mountPath: x('/data', '/etc/config', '/tmp'), readOnly: bool }),
  livenessProbe: probe, readinessProbe: probe, startupProbe: probe, securityContext,
});
const podSpec = (restart) => o({
  containers: container, initContainers: container,
  volumes: list({ name: leaf, configMap: o({ name: ref('ConfigMap') }), secret: o({ secretName: ref('Secret') }), emptyDir: o({}), persistentVolumeClaim: o({ claimName: ref('PersistentVolumeClaim') }) }),
  restartPolicy: v(...restart), serviceAccountName: ref('ServiceAccount'), nodeSelector: o({}), imagePullSecrets: list({ name: ref('Secret') }),
  tolerations: list({ key: x('nvidia.com/gpu', 'node-role.kubernetes.io/control-plane'), operator: v('Equal', 'Exists'), value: leaf, effect: v('NoSchedule', 'PreferNoSchedule', 'NoExecute') }),
  hostNetwork: bool,
  securityContext: o({ runAsNonRoot: bool, runAsUser: x('1000', '10001'), fsGroup: x('1000') }),
});
const podTemplate = (restart) => o({ metadata, spec: podSpec(restart) });
const selector = o({ matchLabels: labels });
const claimSpec = { accessModes: v('ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOncePod'), resources: o({ requests: o({ storage: x('1Gi', '10Gi', '50Gi') }) }), storageClassName: leaf };
const jobSpec = {
  template: podTemplate(['Never', 'OnFailure']), backoffLimit: x('0', '3', '6'), completions: x('1'), parallelism: x('1'),
  activeDeadlineSeconds: x('600', '3600'), ttlSecondsAfterFinished: x('300', '86400'),
};

const verbs = x(...VERBS.map((verb) => `["${verb}"]`), '["get", "list", "watch"]');
const policy = (kind) => list({ apiGroups: x('[""]', '["apps"]', '["batch"]', '["networking.k8s.io"]'), resources: x(...resourcesFor(kind).map((r) => `["${r}"]`)), verbs });
const subjects = list({ kind: v('ServiceAccount', 'User', 'Group'), name: ref('ServiceAccount'), namespace: leaf, apiGroup: v(RBAC_GROUP) });
const roleRef = (...kinds) => o({ apiGroup: v(RBAC_GROUP), kind: v(...kinds), name: x(...DEFAULT_CLUSTER_ROLES) });

const netPeer = { podSelector: selector, namespaceSelector: selector, ipBlock: o({ cidr: x('10.0.0.0/24'), except: leaf }) };
const netPort = { protocol: v('TCP', 'UDP', 'SCTP'), port: x('80', '443', '8080', '53') };

const SPECS = {
  DaemonSet: { spec: o({ selector, template: podTemplate(['Always']), updateStrategy: o({ type: v('RollingUpdate', 'OnDelete') }), minReadySeconds: x('0', '10') }) },
  Role: { rules: policy('Role') },
  ClusterRole: { rules: policy('ClusterRole') },
  RoleBinding: { subjects, roleRef: roleRef('Role', 'ClusterRole') },
  ClusterRoleBinding: { subjects, roleRef: roleRef('ClusterRole') },
  Deployment: { spec: o({ replicas: x('1', '2', '3'), selector, template: podTemplate(['Always']), strategy: o({ type: v('RollingUpdate', 'Recreate') }) }) },
  StatefulSet: { spec: o({ replicas: x('1', '3'), serviceName: ref('Service'), selector, template: podTemplate(['Always']), volumeClaimTemplates: list({ metadata, spec: o(claimSpec) }) }) },
  Job: { spec: o(jobSpec) },
  CronJob: { spec: o({ schedule: x('"0 3 * * *"', '"*/5 * * * *"', '"@daily"'), concurrencyPolicy: v('Allow', 'Forbid', 'Replace'), successfulJobsHistoryLimit: x('3'), failedJobsHistoryLimit: x('1'), startingDeadlineSeconds: x('60', '300'), suspend: bool, timeZone: x('Asia/Seoul', 'Etc/UTC'), jobTemplate: o({ spec: o(jobSpec) }) }) },
  Service: { spec: o({ type: v('ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName'), selector: labels, ports: list({ name: x('http', 'https'), port: x('80', '443'), targetPort: { port: true }, protocol: v('TCP', 'UDP'), nodePort: x('30080') }), clusterIP: x('None') }) },
  ConfigMap: { data: o({}), immutable: bool },
  Secret: { type: v(...Object.keys(SECRET_TYPES)), data: o({}), stringData: o({}), immutable: bool },
  Ingress: { spec: o({ ingressClassName: x('nginx', 'openshift-default', 'traefik', 'haproxy', 'alb'), tls: list({ hosts: leaf, secretName: ref('Secret') }), rules: list({ host: x('app.example.com'), http: o({ paths: list({ path: x('/', '/api'), pathType: v('Prefix', 'Exact', 'ImplementationSpecific'), backend: o({ service: o({ name: ref('Service'), port: o({ number: x('80', '8080'), name: x('http') }) }) }) }) }) }) }) },
  Route: { spec: o({ host: x('app.apps.example.com'), path: x('/'), to: o({ kind: v('Service'), name: ref('Service'), weight: x('100') }), port: o({ targetPort: { port: true } }), tls: o({ termination: v('edge', 'passthrough', 'reencrypt'), insecureEdgeTerminationPolicy: v('Redirect', 'Allow', 'None') }) }) },
  PersistentVolumeClaim: { spec: o({ ...claimSpec, volumeName: ref('PersistentVolume') }) },
  ServiceAccount: { automountServiceAccountToken: bool, imagePullSecrets: list({ name: ref('Secret') }) },
  Namespace: {},
  HorizontalPodAutoscaler: { spec: o({ scaleTargetRef: o({ apiVersion: v('apps/v1'), kind: v('Deployment', 'StatefulSet'), name: ref('Deployment') }), minReplicas: x('1', '2'), maxReplicas: x('5', '10'), metrics: list({ type: v('Resource'), resource: o({ name: v('cpu', 'memory'), target: o({ type: v('Utilization', 'AverageValue'), averageUtilization: x('70', '80'), averageValue: x('500Mi') }) }) }) }) },
  NetworkPolicy: { spec: o({ podSelector: selector, policyTypes: x('["Ingress"]', '["Egress"]', '["Ingress", "Egress"]'), ingress: list({ from: list(netPeer), ports: list(netPort) }), egress: list({ to: list(netPeer), ports: list(netPort) }) }) },
  PodDisruptionBudget: { spec: o({ minAvailable: x('1', '"50%"'), maxUnavailable: x('1', '"25%"'), selector }) },
  ResourceQuota: { spec: o({ hard: o(Object.fromEntries(['requests.cpu', 'requests.memory', 'limits.cpu', 'limits.memory', 'pods', 'services', 'secrets', 'configmaps', 'persistentvolumeclaims', 'requests.storage'].map((key) => [key, leaf]))) }) },
  LimitRange: { spec: o({ limits: list({ type: v('Container', 'Pod', 'PersistentVolumeClaim'), default: resource, defaultRequest: resource, min: resource, max: resource }) }) },
  PersistentVolume: {
    spec: o({
      capacity: o({ storage: x('1Gi', '10Gi', '100Gi') }), accessModes: claimSpec.accessModes, persistentVolumeReclaimPolicy: v('Retain', 'Delete', 'Recycle'),
      storageClassName: leaf, mountOptions: leaf, nfs: o({ server: leaf, path: x('/exports'), readOnly: bool }),
      hostPath: o({ path: x('/data'), type: v('DirectoryOrCreate', 'Directory', 'File') }), local: o({ path: x('/mnt/disks') }),
      csi: o({ driver: leaf, volumeHandle: leaf, fsType: x('ext4', 'xfs') }), volumeMode: v('Filesystem', 'Block'),
      iscsi: o({ targetPortal: leaf, iqn: leaf, lun: x('0'), fsType: x('ext4', 'xfs') }), fc: o({ targetWWNs: leaf, lun: x('0'), fsType: x('ext4', 'xfs') }),
      nodeAffinity: o({}),
    }),
  },
};

const root = (kind) => ({ apiVersion: { values: API_VERSIONS[kind] ? [API_VERSIONS[kind]] : [...new Set(Object.values(API_VERSIONS))] }, kind: v(...KINDS), metadata, ...(SPECS[kind] ?? {}) });

// "key:" or "- key: value" -> { column of the key, whether it starts a list item, key, value }
function parseLine(line) {
  const m = /^( *)(- +)?(?:("[^"]*"|'[^']*'|[^\s:#"'-][^:#]*?|-[^\s:][^:#]*?)( *:)(?:\s+(.*))?)?$/.exec(line);
  if (!m) return null;
  return { column: m[1].length + (m[2]?.length ?? 0), item: Boolean(m[2]), key: m[3]?.replace(/^["']|["']$/g, '') ?? null, value: m[5]?.trim() ?? '' };
}

function documentAround(lines, index) {
  let start = index;
  while (start > 0 && !/^---(\s|$)/.test(lines[start - 1])) start--;
  let end = index + 1;
  while (end < lines.length && !/^---(\s|$)/.test(lines[end])) end++;
  return { start, end };
}

/** Keys of the parent mappings of a position at `column` on line `index`. */
function parentPath(lines, start, index, column, startsItem) {
  const path = [];
  let limit = column;
  // A "- " line may sit at the same column as its parent key.
  let itemColumn = startsItem ? column - 2 : null;
  for (let i = index - 1; i >= start; i--) {
    const info = parseLine(lines[i]);
    if (!info) continue;
    const opens = info.key !== null && (info.value === '' || info.value.startsWith('#'));
    const parent = opens && (info.column < limit || (itemColumn !== null && !info.item && info.column === itemColumn));
    if (parent) {
      path.unshift(info.key);
      limit = info.column;
      itemColumn = info.item ? info.column - 2 : null;
    } else if (info.item && info.column <= limit && info.column > 0) {
      // First line of the current list item: its parent is outside the item.
      if (info.column === limit) itemColumn = info.column - 2;
    }
    if (limit === 0 && itemColumn === null) break;
  }
  return path;
}

/** Keys already written in the same mapping, so they are not offered again. */
function siblings(lines, start, end, index, column, startsItem) {
  const found = new Set();
  const scan = (from, step) => {
    for (let i = from; i >= start && i < end; i += step) {
      const info = parseLine(lines[i]);
      if (!info || (info.key === null && !info.item)) continue;
      if (info.column < column) break;
      if (info.column > column) continue;
      // Another "- " at this column is a different list item.
      if (info.item && step > 0) break;
      if (info.key !== null) found.add(info.key);
      if (info.item && step < 0) break;
    }
  };
  if (!startsItem) scan(index - 1, -1);
  scan(index + 1, 1);
  return found;
}

function lookup(kind, path) {
  let node = { children: root(kind) };
  for (const key of path) {
    node = node.children?.[key];
    if (!node) return null;
  }
  return node;
}

/** Names of the objects of each kind in the file. */
function objectNames(text) {
  const names = {};
  // Line by line: a single regular expression here can backtrack exponentially.
  for (const doc of text.split(/^---.*$/m)) {
    let kind = null;
    let name = null;
    let inMetadata = false;
    for (const line of doc.split('\n')) {
      if (/^\S/.test(line)) {
        inMetadata = /^metadata:/.test(line);
        kind ??= /^kind:[ \t]*["']?(\w+)/.exec(line)?.[1] ?? null;
      } else if (inMetadata) {
        name ??= /^  name:[ \t]*["']?([a-z0-9.-]+)/.exec(line)?.[1] ?? null;
      }
    }
    if (kind && name) (names[kind] ??= []).push(name);
  }
  return names;
}

const item = (label, detail, insert = label) => ({ label, insert, detail });

/**
 * @param {{expose?: string[]}|null} image  facts from the linked Dockerfile
 */
export function completeK8s(text, cursor, { image = null, file = null } = {}) {
  const before = text.slice(0, cursor);
  const lines = text.split('\n');
  const index = before.split('\n').length - 1;
  const lineStart = before.lastIndexOf('\n') + 1;
  const head = before.slice(lineStart);
  const word = /[^\s]*$/.exec(head)[0];
  const from = cursor - word.length;
  if (head.includes('#')) return { from, items: [] };

  const { start, end } = documentAround(lines, index);
  const doc = lines.slice(start, end).join('\n');
  const kind = /^kind:\s*["']?(\w+)/m.exec(doc)?.[1] ?? null;
  const done = (items, extra = {}) => {
    const needle = word.replace(/^["']/, '').toLowerCase();
    const starts = items.filter((i) => i.label.toLowerCase().startsWith(needle));
    const contains = items.filter((i) => !starts.includes(i) && i.label.toLowerCase().includes(needle));
    return { from, items: [...starts, ...contains].filter((i) => i.insert !== word), ...extra };
  };

  const asValue = /^( *)(- +)?([\w./-]+): +[^\s]*$/.exec(head);
  if (asValue) {
    const column = asValue[1].length + (asValue[2]?.length ?? 0);
    const key = asValue[3];
    const path = parentPath(lines, start, index, column, Boolean(asValue[2]));
    const node = lookup(kind, path)?.children?.[key];
    if (!node) return { from, items: [] };
    if (node.values) return done(node.values.map((value) => item(value, key === 'kind' ? 'c.k.kind' : 'c.v.value')));
    // `file` is the whole file when the editor shows only part of it.
    if (node.ref) return done((objectNames(file ?? text)[node.ref] ?? []).map((n) => item(n, 'c.v.inFile')));
    if (node.port) {
      const exposed = (image?.expose ?? []).map((p) => item(p.split('/')[0], 'c.v.fromDockerfile'));
      const seen = new Set(exposed.map((i) => i.label));
      return done([...exposed, ...['80', '8080', '8443', '3000'].filter((p) => !seen.has(p)).map((p) => item(p, 'c.v.example'))], { free: true });
    }
    if (node.image) {
      const colon = word.lastIndexOf(':');
      const tagQuery = colon > word.lastIndexOf('/') ? { repository: word.slice(0, colon), prefix: word.slice(colon + 1) } : null;
      return done(COMMON_IMAGES.filter((n) => n !== 'scratch').map((n) => item(n, imageDetail(n))), { free: true, ...(tagQuery ? { tagQuery } : {}) });
    }
    if (node.examples) return done(node.examples.map((e) => item(e, 'c.v.example')), { free: true });
    return { from, items: [] };
  }

  const asKey = /^( *)(- +)?([\w./-]*)$/.exec(head);
  if (!asKey) return { from, items: [] };
  const startsItem = Boolean(asKey[2]);
  const column = asKey[1].length + (asKey[2]?.length ?? 0);
  const path = parentPath(lines, start, index, column, startsItem);
  const node = lookup(kind, path);
  if (!node?.children) return { from, items: [] };
  // A list needs "- " before its first key.
  const needsDash = node.list && !startsItem && !previousIsSameItem(lines, start, index, column);
  const used = siblings(lines, start, end, index, column, startsItem);
  const childIndent = ' '.repeat(column + (needsDash ? 2 : 0) + 2);
  // Annotations and labels are limited to the ones that mean something on this object.
  const section = path.at(-1);
  const owner = path.includes('template') ? 'Deployment' : kind;
  const meant = (key) => (section === 'annotations' ? annotationFits(key, owner)
    : ['labels', 'matchLabels', 'selector'].includes(section) ? labelFits(key, owner) : true);
  const items = Object.entries(node.children)
    .filter(([key]) => !used.has(key) && meant(key))
    .map(([key, child]) => {
      const dash = needsDash ? '- ' : '';
      let insert = `${dash}${key}: $0`;
      if (child.children) insert = child.list ? `${dash}${key}:\n${childIndent}- $0` : `${dash}${key}:\n${childIndent}$0`;
      // Annotation names are too many to describe one by one.
      return item(key, ANNOTATION_KEYS.includes(key) ? 'c.annotationKey' : `c.k.${key}`, insert);
    });
  return done(items);
}

function previousIsSameItem(lines, start, index, column) {
  for (let i = index - 1; i >= start; i--) {
    const info = parseLine(lines[i]);
    if (!info || (info.key === null && !info.item)) continue;
    if (info.column > column) continue;
    return info.column === column;
  }
  return false;
}

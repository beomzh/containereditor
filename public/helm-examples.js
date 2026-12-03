// Examples to pick from, like the Kubernetes page: each one is a file a chart usually has.

const FULL = 'app.kubernetes.io';

export const HELM_EXAMPLES = [
  { path: 'templates/_helpers.tpl', role: 'helpers', content: `{{/* Labels every object of the chart carries; use it with: {{- include "chart.labels" . | nindent 4 }} */}}
{{- define "chart.labels" -}}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
${FULL}/instance: {{ .Release.Name }}
${FULL}/managed-by: {{ .Release.Service }}
{{- end }}
` },
  { path: 'templates/NOTES.txt', role: 'notes', content: `{{ .Chart.Name }} is installed as "{{ .Release.Name }}" in {{ .Release.Namespace }}.
` },
  { path: 'templates/tests/test-connection.yaml', role: 'test', content: `apiVersion: v1
kind: Pod
metadata:
  name: {{ .Release.Name }}-test
  annotations:
    "helm.sh/hook": test
spec:
  restartPolicy: Never
  containers:
    - name: wget
      image: busybox
      command: ['wget', '-qO-', '{{ .Release.Name }}:{{ .Values.service.port | default 80 }}']
` },
  { path: 'crds/example-crd.yaml', role: 'crd', content: `# Files of crds/ are installed as they are, before the templates; they are not templates.
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: widgets.example.com
spec:
  group: example.com
  scope: Namespaced
  names:
    kind: Widget
    plural: widgets
    singular: widget
  versions:
    - name: v1
      served: true
      storage: true
      schema:
        openAPIV3Schema:
          type: object
          properties:
            spec:
              type: object
              properties:
                size:
                  type: integer
` },
  { path: 'values.schema.json', role: 'schema', content: `{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "replicaCount": { "type": "integer", "minimum": 1 }
  }
}
` },
  { path: 'charts/sub/Chart.yaml', role: 'subchart', content: `apiVersion: v2
name: sub
version: 0.1.0
` },
  { path: '.helmignore', role: 'ignore', content: `.git/
*.swp
*.bak
` },
  { path: 'README.md', role: 'readme', content: `# my-app

What the chart installs and which values it takes.
` },
  { path: 'LICENSE', role: 'license', content: 'Put the license text of the chart here.\n' },
];

// Examples for one named workload or object. Several can be added: each takes a name, its own file
// and its own entry in values.yaml, so two Deployments never share a value.
const L = `${FULL}/name: __NAME__
${FULL}/instance: {{ .Release.Name }}`;
const IMAGE = '"{{ .Values.__KEY__.image.repository }}:{{ .Values.__KEY__.image.tag | default .Chart.AppVersion }}"';

export const PER_NAME = [
  { id: 'deployment', role: 'deployment', name: 'web', suffix: '', values: { replicas: 1, image: { repository: 'nginx', tag: '1.27-alpine' }, port: 80 },
    content: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}-__NAME__
spec:
  replicas: {{ .Values.__KEY__.replicas }}
  selector:
    matchLabels:
      ${L.replace(/\n/g, '\n      ')}
  template:
    metadata:
      labels:
        ${L.replace(/\n/g, '\n        ')}
    spec:
      containers:
        - name: __NAME__
          image: ${IMAGE}
          ports:
            - containerPort: {{ .Values.__KEY__.port }}
` },
  { id: 'statefulset', role: 'statefulset', name: 'db', suffix: '', values: { replicas: 1, image: { repository: 'postgres', tag: '16-alpine' }, port: 5432, storage: '1Gi' },
    content: `apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: {{ .Release.Name }}-__NAME__
spec:
  serviceName: {{ .Release.Name }}-__NAME__
  replicas: {{ .Values.__KEY__.replicas }}
  selector:
    matchLabels:
      ${L.replace(/\n/g, '\n      ')}
  template:
    metadata:
      labels:
        ${L.replace(/\n/g, '\n        ')}
    spec:
      containers:
        - name: __NAME__
          image: ${IMAGE}
          ports:
            - containerPort: {{ .Values.__KEY__.port }}
          volumeMounts:
            - name: data
              mountPath: /data
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        resources:
          requests:
            storage: {{ .Values.__KEY__.storage | quote }}
` },
  { id: 'daemonset', role: 'daemonset', name: 'agent', suffix: '', values: { image: { repository: 'busybox', tag: '1.36' } },
    content: `apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: {{ .Release.Name }}-__NAME__
spec:
  selector:
    matchLabels:
      ${L.replace(/\n/g, '\n      ')}
  template:
    metadata:
      labels:
        ${L.replace(/\n/g, '\n        ')}
    spec:
      containers:
        - name: __NAME__
          image: ${IMAGE}
          command: ["sleep", "infinity"]
` },
  { id: 'service', role: 'service', name: 'web', suffix: 'Service', values: { type: 'ClusterIP', port: 80, targetPort: 80 },
    content: `# The name is the one of the workload it points to.
apiVersion: v1
kind: Service
metadata:
  name: {{ .Release.Name }}-__NAME__
spec:
  type: {{ .Values.__KEY__.type }}
  selector:
    ${L.replace(/\n/g, '\n    ')}
  ports:
    - port: {{ .Values.__KEY__.port }}
      targetPort: {{ .Values.__KEY__.targetPort }}
` },
  { id: 'ingress', role: 'ingress', name: 'web', suffix: 'Ingress', values: { enabled: false, host: 'web.example.com', port: 80 },
    content: `{{- if .Values.__KEY__.enabled }}
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: {{ .Release.Name }}-__NAME__
spec:
  rules:
    - host: {{ .Values.__KEY__.host | quote }}
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: {{ .Release.Name }}-__NAME__
                port:
                  number: {{ .Values.__KEY__.port }}
{{- end }}
` },
  { id: 'configmap', role: 'configmap', name: 'web', suffix: 'Config', values: { data: { greeting: 'hello' } },
    content: `apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-__NAME__
data:
  {{- toYaml .Values.__KEY__.data | nindent 2 }}
` },
];

/** my-app -> myApp, the name of the entry in values.yaml. */
export const valuesKey = (name, suffix = '') => name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()) + suffix;

/** The file and the values of an example for the name given. */
export function fromExample(example, name) {
  const key = valuesKey(name, example.suffix);
  const fill = (text) => text.replaceAll('__NAME__', name).replaceAll('__KEY__', key);
  return { path: `templates/${example.id}-${name}.yaml`, content: fill(example.content), key, values: example.values };
}

/** values.yaml with the entry added (existing text and comments stay); null when it cannot be done. */
export function addEntry(YAML, text, key, values) {
  const doc = YAML.parseDocument(text);
  if (doc.errors.length || doc.hasIn([key])) return null;
  doc.setIn([key], doc.createNode(values));
  return doc.toString();
}

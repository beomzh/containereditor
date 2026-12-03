// Examples to pick from, like the Kubernetes page: each one is a file a chart usually has.

const FULL = 'app.kubernetes.io';

export const HELM_EXAMPLES = [
  { path: 'templates/deployment.yaml', role: 'deployment', content: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}
  labels:
    {{- include "chart.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount | default 1 }}
  selector:
    matchLabels:
      ${FULL}/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        ${FULL}/instance: {{ .Release.Name }}
    spec:
      containers:
        - name: app
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
          ports:
            - containerPort: 80
` },
  { path: 'templates/daemonset.yaml', role: 'daemonset', content: `apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: {{ .Release.Name }}
spec:
  selector:
    matchLabels:
      ${FULL}/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        ${FULL}/instance: {{ .Release.Name }}
    spec:
      containers:
        - name: agent
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
` },
  { path: 'templates/statefulset.yaml', role: 'statefulset', content: `apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: {{ .Release.Name }}
spec:
  serviceName: {{ .Release.Name }}
  replicas: {{ .Values.replicaCount | default 1 }}
  selector:
    matchLabels:
      ${FULL}/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        ${FULL}/instance: {{ .Release.Name }}
    spec:
      containers:
        - name: app
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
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
            storage: {{ .Values.storage | default "1Gi" }}
` },
  { path: 'templates/service.yaml', role: 'service', content: `apiVersion: v1
kind: Service
metadata:
  name: {{ .Release.Name }}
spec:
  selector:
    ${FULL}/instance: {{ .Release.Name }}
  ports:
    - port: {{ .Values.service.port | default 80 }}
      targetPort: 80
` },
  { path: 'templates/ingress.yaml', role: 'ingress', content: `{{- if .Values.ingress.enabled }}
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: {{ .Release.Name }}
spec:
  rules:
    - host: {{ .Values.ingress.host | quote }}
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: {{ .Release.Name }}
                port:
                  number: {{ .Values.service.port | default 80 }}
{{- end }}
` },
  { path: 'templates/configmap.yaml', role: 'configmap', content: `apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-config
data:
  greeting: {{ .Values.greeting | default "hello" | quote }}
` },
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

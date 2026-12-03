{{- define "ce.name" -}}containereditor{{- end -}}

{{- define "ce.fullname" -}}
{{- if contains "containereditor" .Release.Name -}}{{ .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else -}}{{ printf "%s-containereditor" .Release.Name | trunc 63 | trimSuffix "-" }}{{- end -}}
{{- end -}}

{{- define "ce.labels" -}}
app.kubernetes.io/name: {{ include "ce.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | quote }}
{{- end -}}

{{- define "ce.selector" -}}
app.kubernetes.io/name: {{ include "ce.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "ce.image" -}}
{{ .Values.image.repository }}:{{ .Values.image.tag | default (printf "v%s" .Chart.AppVersion) }}
{{- end -}}

{{/* The editor is opened to other computers in every mode but clusterIP. */}}
{{- define "ce.remote" -}}{{ ne .Values.expose.mode "clusterIP" }}{{- end -}}

{{- define "ce.authEnabled" -}}{{ or .Values.auth.enabled (eq (include "ce.remote" .) "true") }}{{- end -}}

{{- define "ce.openshift" -}}{{ or .Values.openshift (.Capabilities.APIVersions.Has "route.openshift.io/v1") }}{{- end -}}

{{- define "ce.loginSecret" -}}
{{- if .Values.auth.existingSecret -}}{{ .Values.auth.existingSecret }}{{- else -}}{{ include "ce.fullname" . }}-login{{- end -}}
{{- end -}}

{{- define "ce.dataClaim" -}}
{{- if .Values.persistence.existingClaim -}}{{ .Values.persistence.existingClaim }}{{- else -}}{{ include "ce.fullname" . }}-data{{- end -}}
{{- end -}}

{{- define "ce.workClaim" -}}
{{- if .Values.work.existingClaim -}}{{ .Values.work.existingClaim }}{{- else -}}{{ include "ce.fullname" . }}-work{{- end -}}
{{- end -}}

{{- define "ce.caMap" -}}
{{- if .Values.caCertificates.existingConfigMap -}}{{ .Values.caCertificates.existingConfigMap }}{{- else -}}{{ include "ce.fullname" . }}-ca{{- end -}}
{{- end -}}

{{/* The options of "serve". */}}
{{- define "ce.args" -}}
- serve
{{- if eq .Values.expose.mode "nodePort" }}
- --allow-any-ip
{{- else if or (eq .Values.expose.mode "ingress") (eq .Values.expose.mode "route") }}
- --allow-host
- {{ required "expose.host is required for ingress and route" .Values.expose.host | quote }}
{{- end }}
{{- if .Values.features.registryAdmin }}
- --allow-registry-admin
{{- end }}
{{- if .Values.features.files }}
- --allow-files
{{- end }}
{{- end -}}

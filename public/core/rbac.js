// Names used by the permission builder and the RBAC checks.
// See https://kubernetes.io/docs/reference/access-authn-authz/rbac/

export const RBAC_GROUP = 'rbac.authorization.k8s.io';

/** resource -> API group ("" is the core group). */
export const RBAC_RESOURCES = {
  pods: '', 'pods/log': '', 'pods/exec': '', 'pods/portforward': '', services: '', endpoints: '', configmaps: '', secrets: '',
  persistentvolumeclaims: '', serviceaccounts: '', events: '',
  deployments: 'apps', statefulsets: 'apps', daemonsets: 'apps', replicasets: 'apps',
  jobs: 'batch', cronjobs: 'batch', horizontalpodautoscalers: 'autoscaling',
  ingresses: 'networking.k8s.io', networkpolicies: 'networking.k8s.io', routes: 'route.openshift.io',
  roles: RBAC_GROUP, rolebindings: RBAC_GROUP,
};
/** Resources that exist outside namespaces: only a ClusterRole can grant them. */
export const CLUSTER_RESOURCES = {
  nodes: '', namespaces: '', persistentvolumes: '', storageclasses: 'storage.k8s.io', clusterroles: RBAC_GROUP, clusterrolebindings: RBAC_GROUP,
};
const ALL = { ...RBAC_RESOURCES, ...CLUSTER_RESOURCES };

/** Resources that are usually granted together; every resource is in exactly one group. */
export const RESOURCE_GROUPS = [
  ['workloads', ['pods', 'pods/log', 'pods/exec', 'pods/portforward', 'deployments', 'statefulsets', 'daemonsets', 'replicasets', 'jobs', 'cronjobs', 'horizontalpodautoscalers', 'events']],
  ['network', ['services', 'endpoints', 'ingresses', 'routes', 'networkpolicies']],
  ['config', ['configmaps', 'secrets']],
  ['storage', ['persistentvolumeclaims']],
  ['access', ['serviceaccounts', 'roles', 'rolebindings']],
  ['cluster', Object.keys(CLUSTER_RESOURCES)],
];

export const VERBS = ['get', 'list', 'watch', 'create', 'update', 'patch', 'delete', 'deletecollection'];
export const READ_VERBS = ['get', 'list', 'watch'];
export const WRITE_VERBS = [...READ_VERBS, 'create', 'update', 'patch', 'delete'];
// Valid only for special resources.
export const SPECIAL_VERBS = ['*', 'bind', 'escalate', 'impersonate', 'use', 'approve', 'sign'];
export const DEFAULT_CLUSTER_ROLES = ['view', 'edit', 'admin', 'cluster-admin'];

export const resourcesFor = (kind) => Object.keys(kind === 'ClusterRole' ? ALL : RBAC_RESOURCES);
export const groupOf = (resource) => (Object.hasOwn(ALL, resource) ? ALL[resource] : null);
export const isClusterResource = (resource) => Object.hasOwn(CLUSTER_RESOURCES, resource);

/** One rule per API group, as "kubectl create role" writes them. */
export function rulesFor(resources, verbs) {
  const groups = new Map();
  for (const resource of resources) {
    const group = groupOf(resource) ?? '';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(resource);
  }
  return [...groups].map(([group, list]) => ({ apiGroups: [group], resources: list, verbs: [...verbs] }));
}

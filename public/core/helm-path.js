// Which paths a chart may have. The same rule is used by the Helm page and by the server, so what the
// page lets you add is what the server accepts.

const SEGMENT = '[A-Za-z0-9_][A-Za-z0-9._-]*';
const FOLDERS = ['templates', 'crds', 'charts'];
const CHART_PATH = new RegExp(
  `^(Chart\\.yaml|values\\.yaml|values\\.schema\\.json|\\.helmignore|README\\.md|LICENSE|(${FOLDERS.join('|')})/${SEGMENT}(/${SEGMENT})*)$`);

export const isChartPath = (path) => typeof path === 'string' && path.length <= 200 && CHART_PATH.test(path);

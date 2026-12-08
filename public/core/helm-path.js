// Which paths a chart may have. The same rule is used by the Helm page and by the server, so what the
// page lets you add is what the server accepts: any file inside the chart, with plain names. Packed
// subcharts (.tgz) are not text and are left out.

const SEGMENT = '[A-Za-z0-9_][A-Za-z0-9._-]*';
const CHART_PATH = new RegExp(`^(${SEGMENT}/)*(${SEGMENT}|\\.helmignore)$`);
const PACKED = /\.(tgz|tar|gz|zip)$/i;

export const isChartPath = (path) => typeof path === 'string' && path.length <= 200 && CHART_PATH.test(path) && !PACKED.test(path);

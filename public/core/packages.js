// Common packages by what they provide. The name differs between distributions.
// [commands or keywords, rpm (dnf/yum/microdnf), deb (apt), apk (Alpine)]

const SYSTEM = [
  ['curl', 'curl', 'curl', 'curl'], ['wget', 'wget', 'wget', 'wget'], ['telnet', 'telnet', 'telnet', 'busybox-extras'],
  ['ping', 'iputils', 'iputils-ping', 'iputils'], ['dig nslookup', 'bind-utils', 'dnsutils', 'bind-tools'],
  ['netstat ifconfig', 'net-tools', 'net-tools', 'net-tools'], ['ss ip', 'iproute', 'iproute2', 'iproute2'],
  ['nc ncat netcat', 'nmap-ncat', 'netcat-openbsd', 'netcat-openbsd'], ['traceroute', 'traceroute', 'traceroute', 'traceroute'],
  ['tcpdump', 'tcpdump', 'tcpdump', 'tcpdump'], ['nmap', 'nmap', 'nmap', 'nmap'],
  ['ps top', 'procps-ng', 'procps', 'procps'], ['lsof', 'lsof', 'lsof', 'lsof'], ['strace', 'strace', 'strace', 'strace'],
  ['vi vim', 'vim-enhanced', 'vim', 'vim'], ['less', 'less', 'less', 'less'], ['find xargs', 'findutils', 'findutils', 'findutils'],
  ['which', 'which', 'debianutils', 'which'], ['tar', 'tar', 'tar', 'tar'], ['gzip', 'gzip', 'gzip', 'gzip'],
  ['zip', 'zip', 'zip', 'zip'], ['unzip', 'unzip', 'unzip', 'unzip'], ['jq', 'jq', 'jq', 'jq'], ['git', 'git', 'git', 'git'],
  ['ssh scp', 'openssh-clients', 'openssh-client', 'openssh-client'], ['rsync', 'rsync', 'rsync', 'rsync'],
  ['openssl', 'openssl', 'openssl', 'openssl'], ['certificates https', 'ca-certificates', 'ca-certificates', 'ca-certificates'],
  ['timezone', 'tzdata', 'tzdata', 'tzdata'], ['bash', 'bash', 'bash', 'bash'], ['sudo', 'sudo', 'sudo', 'sudo'],
  ['useradd groupadd adduser', 'shadow-utils', 'passwd', 'shadow'], ['envsubst', 'gettext', 'gettext-base', 'gettext'],
  ['make', 'make', 'make', 'make'], ['gcc', 'gcc', 'gcc', 'gcc'], ['g++ c++', 'gcc-c++', 'g++', 'g++'],
  ['python', 'python3', 'python3', 'python3'], ['pip', 'python3-pip', 'python3-pip', 'py3-pip'],
  ['java jre', 'java-21-openjdk-headless', 'openjdk-17-jre-headless', 'openjdk21-jre-headless'],
  ['javac jdk', 'java-21-openjdk-devel', 'openjdk-17-jdk-headless', 'openjdk21'],
  ['node npm', 'nodejs', 'nodejs', 'nodejs'], ['nginx', 'nginx', 'nginx', 'nginx'], ['httpd apache', 'httpd', 'apache2', 'apache2'],
  ['psql postgres', 'postgresql', 'postgresql-client', 'postgresql-client'], ['mysql mariadb', 'mariadb', 'default-mysql-client', 'mariadb-client'],
  ['redis-cli redis', 'redis', 'redis-tools', 'redis'], ['htop', 'htop', 'htop', 'htop'], ['supervisor', 'supervisor', 'supervisor', 'supervisor'],
  ['fonts', 'dejavu-sans-fonts', 'fonts-dejavu', 'font-dejavu'], ['locale', 'glibc-langpack-ko', 'locales', 'musl-locales'],
];

const PYTHON = ['requests', 'flask', 'django', 'fastapi', 'uvicorn', 'gunicorn', 'numpy', 'pandas', 'pytest', 'pyyaml', 'sqlalchemy', 'psycopg2-binary', 'redis', 'boto3'];
const NODE = ['express', 'koa', 'fastify', 'axios', 'lodash', 'dotenv', 'pm2', 'typescript', 'nodemon', 'serve', 'pg', 'redis', 'winston', 'jest'];

const MANAGERS = [
  [/^(dnf|yum|microdnf)$/, 'install', 1], [/^(apt-get|apt)$/, 'install', 2], [/^apk$/, 'add', 3],
  [/^pip3?$/, 'install', 'pip'], [/^npm$/, '(?:install|i)', 'npm'],
];

/**
 * The package candidates for a shell command that ends at the cursor, or null when it is not
 * installing packages. `command` is the part after the last && ; or |.
 */
export function packagesFor(command) {
  for (const [name, verb, family] of MANAGERS) {
    const tokens = command.trim().split(/\s+/);
    const at = tokens.findIndex((t) => name.test(t));
    if (at < 0) continue;
    const rest = tokens.slice(at + 1);
    const verbAt = rest.findIndex((t) => new RegExp(`^${verb}$`).test(t));
    if (verbAt < 0) continue;
    const used = new Set(rest.slice(verbAt + 1));
    if (family === 'pip' || family === 'npm') {
      return (family === 'pip' ? PYTHON : NODE).filter((p) => !used.has(p)).map((p) => ({ name: p, tool: p }));
    }
    return SYSTEM.map(([tool, ...names]) => ({ name: names[family - 1], tool })).filter((p) => !used.has(p.name));
  }
  return null;
}

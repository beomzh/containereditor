// The Help window. Text is [en, ko, zh, ja]; commands are the same in every language.

const ORDER = ['en', 'ko', 'zh', 'ja'];
const RUN = 'run --rm --init -p 127.0.0.1:4173:4173';

export const HELP = [
  {
    title: ['Basic use', '기본 사용법', '基本用法', '基本的な使い方'],
    steps: [
      ['Pick a template under "New…", or open or drop a file.', '"새로 만들기"에서 템플릿을 고르거나 파일을 열거나 끌어다 놓습니다.', '从"新建"选择模板，或打开、拖入文件。', '「新規作成」でテンプレートを選ぶか、ファイルを開くかドロップします。'],
      ['Change values in the forms on the left, or type in the editor. Both stay in step.', '왼쪽 폼에서 값을 바꾸거나 가운데 편집기에 직접 입력합니다. 서로 바로 반영됩니다.', '在左侧表单修改，或直接在编辑器中输入，两者实时同步。', '左のフォームで変更するか、エディターに直接入力します。すぐに同期します。'],
      ['Fix what the list under the editor reports; click an item to jump to its line.', '편집기 아래의 검사 결과를 확인합니다. 항목을 누르면 해당 줄로 이동합니다.', '查看编辑器下方的检查结果，点击条目跳转到对应行。', 'エディター下の指摘を確認します。項目をクリックすると該当行へ移動します。'],
      ['"Save" downloads the file. The browser keeps a draft, but save what matters.', '"저장"을 누르면 파일을 내려받습니다. 브라우저에 임시 저장되지만 중요한 것은 저장하세요.', '点"保存"下载文件。浏览器会保留草稿，但重要内容请保存。', '「保存」でダウンロードします。下書きは残りますが、大事なものは保存してください。'],
      ['"Server files" opens, saves and downloads files of a folder on the server (start with --allow-files).', '"서버 파일"은 서버 폴더의 파일을 열고 저장하고 내려받습니다 (--allow-files 로 시작).', '"服务器文件"可打开、保存和下载服务器目录中的文件（以 --allow-files 启动）。', '「サーバーファイル」でサーバーのフォルダーのファイルを開く・保存・ダウンロードできます (--allow-files で起動)。'],
      ['Drag the bars beside the editor to resize the side panels; ‹ › folds them.', '편집기 양옆 막대를 끌면 좌우 패널 너비가 바뀌고, ‹ › 로 접습니다.', '拖动编辑器两侧的分隔条调整面板宽度，‹ › 可折叠。', 'エディター両側のバーをドラッグして幅を変え、‹ › で折りたためます。'],
      ['On the Kubernetes page, the "Helm chart" card turns the YAML into a chart you can download (.tgz) and install with helm.', 'Kubernetes 화면의 "Helm 차트" 카드는 YAML 을 차트(.tgz)로 만들어 내려받게 하며 helm 으로 설치할 수 있습니다.', '在 Kubernetes 页面，"Helm 图表"卡片可把 YAML 生成图表（.tgz）并下载，用 helm 安装。', 'Kubernetes ページの「Helm チャート」カードは YAML をチャート (.tgz) にしてダウンロードでき、helm でインストールできます。'],
      ['In the Helm chart card, tick which values go to values.yaml (recommended ones, or any plain value of any object). Secret values are always asked for at install.', 'Helm 차트 카드에서 values.yaml 로 뺄 값을 체크합니다 (권장 항목이나 어떤 오브젝트의 일반 값이든). Secret 값은 항상 설치할 때 받습니다.', '在 Helm 图表卡片中勾选放入 values.yaml 的值（推荐项或任意对象的任意普通值）。Secret 的值始终在安装时提供。', 'Helm チャートカードで values.yaml に移す値にチェックします (推奨項目か任意のオブジェクトの任意の通常値)。Secret の値は常にインストール時に求めます。'],
      ['The Helm tab edits the files of a chart (Chart.yaml, values.yaml, templates). With --allow-helm, Lint and Render run helm on the server.', 'Helm 탭은 차트의 파일(Chart.yaml, values.yaml, 템플릿)을 편집합니다. --allow-helm 이면 검사·렌더링이 서버의 helm 을 실행합니다.', 'Helm 标签页用于编辑图表的文件（Chart.yaml、values.yaml、模板）。开启 --allow-helm 后，检查和渲染会在服务器上运行 helm。', 'Helm タブはチャートのファイル (Chart.yaml、values.yaml、テンプレート) を編集します。--allow-helm なら、検査とレンダリングがサーバーの helm を実行します。'],
    ],
  },
  {
    title: ['Checking images', '이미지 확인', '检查镜像', 'イメージの確認'],
    steps: [
      ['"Check images" asks each registry whether the image and tag exist, and for which platforms.', '"이미지 확인"은 레지스트리에 이미지·태그가 있는지, 어떤 플랫폼용인지 묻습니다.', '"检查镜像"向镜像仓库查询镜像和标签是否存在及支持的平台。', '「イメージ確認」はレジストリにイメージとタグの有無、対応プラットフォームを問い合わせます。'],
      ['"No image for linux/amd64" means the image exists only for other platforms (Windows images need windows/amd64). Use the button under the message to switch.', '"linux/amd64 용 이미지가 없습니다"는 다른 플랫폼용만 있다는 뜻입니다 (Windows 이미지는 windows/amd64). 메시지 아래 버튼으로 바꿉니다.', '"没有 linux/amd64 镜像"表示只提供其他平台（Windows 镜像需选 windows/amd64）。用提示下方的按钮切换。', '「linux/amd64 用がありません」は他のプラットフォーム用のみという意味です (Windows イメージは windows/amd64)。下のボタンで切り替えます。'],
    ],
  },
  {
    title: ['Private registries', '사설 레지스트리', '私有镜像仓库', 'プライベートレジストリ'],
    steps: [
      ['Only well-known public registries are contacted unless you add yours.', '알려진 공개 레지스트리 외에는 직접 추가해야 접속합니다.', '除常见公共仓库外，需先添加才会连接。', '既知の公開レジストリ以外は、追加しないと接続しません。'],
      ['While running: start with --allow-registry-admin, open "Registries", enter the admin token from the server log, then the host (and login if private).', '실행 중에 추가: --allow-registry-admin 으로 시작하고 "레지스트리" 화면에서 서버 로그의 관리자 토큰을 입력한 뒤 호스트(비공개면 계정)를 넣습니다.', '运行中添加：用 --allow-registry-admin 启动，打开"镜像仓库"，输入服务器日志中的管理员令牌，再填写主机（私有仓库需账号）。', '実行中に追加: --allow-registry-admin で起動し、「レジストリ」でサーバーログの管理者トークンを入力してから、ホスト (非公開ならアカウント) を入力します。'],
      ['At start: set CONTAINEREDITOR_REGISTRIES, and CONTAINEREDITOR_AUTH_FILE for logins. A private CA needs NODE_EXTRA_CA_CERTS (restart needed).', '시작할 때 지정: CONTAINEREDITOR_REGISTRIES, 로그인은 CONTAINEREDITOR_AUTH_FILE. 사설 CA 는 NODE_EXTRA_CA_CERTS 가 필요합니다 (재시작 필요).', '启动时指定：CONTAINEREDITOR_REGISTRIES，登录用 CONTAINEREDITOR_AUTH_FILE。私有 CA 需要 NODE_EXTRA_CA_CERTS（需重启）。', '起動時に指定: CONTAINEREDITOR_REGISTRIES、ログインは CONTAINEREDITOR_AUTH_FILE。プライベート CA には NODE_EXTRA_CA_CERTS が必要です (再起動が必要)。'],
      ['Each entry in "Registries" shows whether the editor reaches it: the address the name resolves to (DNS), the answer of the registry, and the login.', '"레지스트리" 화면의 각 항목에 통신 여부가 표시됩니다: 이름이 조회된 주소(DNS), 레지스트리 응답, 로그인.', '"镜像仓库"中的每一项会显示通信结果：名称解析到的地址（DNS）、仓库响应和登录。', '「レジストリ」の各項目に通信結果が表示されます: 名前解決のアドレス (DNS)、レジストリの応答、ログイン。'],
    ],
  },
  {
    title: ['Environment variables', '환경 변수 사용법', '环境变量', '環境変数'],
    steps: [
      ['Put them before the command, or before the image name with -e. Text after the image name goes to the editor, not to the environment.', '명령 앞에, 컨테이너는 이미지 이름 앞에 -e 로 지정합니다. 이미지 이름 뒤에 쓴 것은 환경 변수가 되지 않습니다.', '写在命令之前；容器用 -e 并放在镜像名之前。镜像名之后的内容不会成为环境变量。', 'コマンドの前、コンテナーではイメージ名の前に -e で指定します。イメージ名の後ろは環境変数になりません。'],
    ],
    code: [
      'CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor serve',
      `docker ${RUN} -e CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor`,
      `podman ${RUN} -e CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor`,
      'docker compose -f deploy/compose/docker-compose.yaml up -d   # values from deploy/compose/.env',
    ],
    table: [
      ['CONTAINEREDITOR_REGISTRIES', ['Extra registry hosts, comma separated', '추가로 허용할 레지스트리 (쉼표 구분)', '额外允许的仓库（逗号分隔）', '追加で許可するレジストリ (カンマ区切り)']],
      ['CONTAINEREDITOR_AUTH_FILE', ['Login file from "podman login --authfile"', '"podman login --authfile" 로 만든 로그인 파일', '"podman login --authfile" 生成的登录文件', '"podman login --authfile" のログインファイル']],
      ['CONTAINEREDITOR_REGISTRY_FILE', ['Keeps registries added in this window', '"레지스트리" 화면에서 추가한 것을 저장할 파일', '保存在"镜像仓库"中添加的内容', '「レジストリ」で追加した内容の保存先']],
      ['CONTAINEREDITOR_ADMIN_TOKEN', ['Fixed admin token (16+ characters)', '관리자 토큰 고정 (16자 이상)', '固定管理员令牌（16 位以上）', '管理者トークンを固定 (16 文字以上)']],
      ['CONTAINEREDITOR_USER', ['Sign-in user name (default admin)', '로그인 사용자 이름 (기본 admin)', '登录用户名（默认 admin）', 'サインインのユーザー名 (既定 admin)']],
      ['CONTAINEREDITOR_PASSWORD', ['Sign-in password, 8+ characters (required for remote access)', '로그인 비밀번호 8자 이상 (원격 접속 시 필수)', '登录密码，至少 8 位（远程访问必填）', 'サインインのパスワード 8 文字以上 (リモート時は必須)']],
      ['NODE_EXTRA_CA_CERTS', ['PEM file of a private CA', '사설 CA 의 PEM 파일', '私有 CA 的 PEM 文件', 'プライベート CA の PEM ファイル']],
      ['CONTAINEREDITOR_LANG', ['Default language: en, ko, zh, ja', '기본 언어: en, ko, zh, ja', '默认语言：en、ko、zh、ja', '既定の言語: en, ko, zh, ja']],
      ['CONTAINEREDITOR_LOG_FILE', ['Also write logs to this file (off by default)', '로그를 이 파일에도 기록 (기본은 끔)', '同时把日志写入该文件（默认关闭）', 'ログをこのファイルにも記録 (既定は無効)']],
      ['CONTAINEREDITOR_LOG_MAX_SIZE', ['Rotate the log file at this size (default 10m)', '이 크기가 되면 로그 파일 교체 (기본 10m)', '日志文件达到该大小时轮转（默认 10m）', 'このサイズでログファイルを切り替え (既定 10m)']],
      ['CONTAINEREDITOR_LOG_MAX_FILES', ['Rotated files to keep (default 5)', '남길 이전 로그 파일 수 (기본 5)', '保留的历史日志文件数（默认 5）', '残す過去ログの数 (既定 5)']],
    ],
  },
  {
    title: ['Building and remote access', '빌드와 원격 접속', '构建与远程访问', 'ビルドとリモートアクセス'],
    steps: [
      ['Building is off until you start with --allow-build.', '빌드는 --allow-build 로 시작해야 켜집니다.', '需用 --allow-build 启动才能构建。', 'ビルドは --allow-build で起動すると有効になります。'],
      ['Other computers: set CONTAINEREDITOR_PASSWORD and add --allow-any-ip or --allow-host NAME. The browser asks for the user name and password. Traffic is plain HTTP.', '다른 컴퓨터에서: CONTAINEREDITOR_PASSWORD 를 지정하고 --allow-any-ip 또는 --allow-host 이름을 추가합니다. 브라우저가 아이디와 비밀번호를 묻습니다. 통신은 암호화되지 않습니다.', '其他电脑访问：设置 CONTAINEREDITOR_PASSWORD 并加上 --allow-any-ip 或 --allow-host 名称。浏览器会询问用户名和密码。通信为明文 HTTP。', '他のコンピューターから: CONTAINEREDITOR_PASSWORD を指定し、--allow-any-ip か --allow-host 名前を追加します。ブラウザーがユーザー名とパスワードを尋ねます。通信は平文の HTTP です。'],
      ['Command line: containereditor help. Editing keys: F1.', '명령줄 도움말: containereditor help. 편집 단축키: F1.', '命令行帮助：containereditor help。编辑快捷键：F1。', 'コマンドラインのヘルプ: containereditor help。編集ショートカット: F1。'],
    ],
  },
];

export function attachHelp(button, lang, t) {
  const dialog = document.createElement('dialog');
  dialog.className = 'window guide';
  document.body.append(dialog);
  const make = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  button.addEventListener('click', () => {
    const at = Math.max(0, ORDER.indexOf(lang()));
    const close = make('button', t('k.closeWindow'), 'primary');
    close.addEventListener('click', () => dialog.close());
    const sections = HELP.map((section, n) => {
      const details = make('details');
      details.open = n === 0;
      details.append(make('summary', section.title[at]));
      const list = make('ul');
      list.append(...section.steps.map((step) => make('li', step[at])));
      details.append(list);
      if (section.code) details.append(make('pre', section.code.join('\n'), 'block mono'));
      if (section.table) {
        const table = make('table');
        for (const [name, text] of section.table) {
          const row = make('tr');
          row.append(make('td', name, 'mono'), make('td', text[at]));
          table.append(row);
        }
        details.append(table);
      }
      return details;
    });
    dialog.replaceChildren(make('h2', t('ui.help')), ...sections, close);
    dialog.showModal();
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

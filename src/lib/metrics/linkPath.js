// 指标库模型来源的路径换算（Task F.2，纯函数）：
// - ModelLink.path 存为相对指标库文件的路径（统一 '/' 分隔；跨盘符/UNC 根不同时存绝对路径）；
// - resolveLinkPath 按指标库文件所在目录还原绝对路径（POSIX 与 Windows 均可）；
// - rebaseModelLinks：指标库另存到新位置时，按新文件位置重算每个关联的相对路径。
// 约定同本目录：不修改入参，== null 风格。

const DRIVE_RE = /^([A-Za-z]):[\\/]/;
const UNC_RE = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/;
export const isText = value => typeof value === 'string' && value !== '';
const splitSegments = text => text.split(/[\\/]+/).filter(part => part !== '');

// 绝对路径 → {root, key（比较用）, windows, segments}；非绝对路径为 null
const parseAbsolute = (text) => {
  if (!isText(text)) return null;
  const drive = DRIVE_RE.exec(text);
  if (drive) {
    const root = `${drive[1].toUpperCase()}:`;
    return {root, key: root, windows: true, segments: splitSegments(text.slice(2))};
  }
  const unc = UNC_RE.exec(text);
  if (unc) {
    const root = `\\\\${unc[1]}\\${unc[2]}`;
    const rest = splitSegments(text.slice(unc[0].length));
    return {root, key: root.toLowerCase(), windows: true, segments: rest};
  }
  if (text.charAt(0) === '/') {
    return {root: '/', key: '/', windows: false, segments: splitSegments(text)};
  }
  return null;
};

// 规范化 '.' 与 '..'（越过根目录的 '..' 丢弃）
const normalizeSegments = (segments) => {
  const out = [];
  segments.forEach((part) => {
    if (part === '.') return;
    if (part === '..') {
      out.pop();
      return;
    }
    out.push(part);
  });
  return out;
};

const formatAbsolute = (parsed, segments) => (parsed.windows
  ? `${parsed.root}\\${segments.join('\\')}`
  : `/${segments.join('/')}`);

const sameSegment = (windows, a, b) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);

// 关联路径 → 绝对路径（相对于 projectPath 所在目录）；无法解析时为 null
export const resolveLinkPath = (projectPath, linkPath) => {
  if (!isText(linkPath)) return null;
  const absolute = parseAbsolute(linkPath);
  if (absolute != null) return formatAbsolute(absolute, normalizeSegments(absolute.segments));
  const base = parseAbsolute(projectPath);
  if (base == null) return null;
  const dir = base.segments.slice(0, -1);
  return formatAbsolute(base, normalizeSegments(dir.concat(splitSegments(linkPath))));
};

// 绝对路径 → 存入关联的路径：同根时为相对 projectPath 所在目录的路径（'/' 分隔），否则原样（绝对）
export const relativeLinkPath = (projectPath, targetPath) => {
  const target = parseAbsolute(targetPath);
  const base = parseAbsolute(projectPath);
  if (target == null || base == null) return targetPath;
  if (target.windows !== base.windows || target.key !== base.key) return targetPath;
  const dir = normalizeSegments(base.segments).slice(0, -1);
  const segments = normalizeSegments(target.segments);
  let common = 0;
  while (common < dir.length && common < segments.length
    && sameSegment(base.windows, dir[common], segments[common])) {
    common += 1;
  }
  const ups = [];
  for (let i = common; i < dir.length; i += 1) ups.push('..');
  return ups.concat(segments.slice(common)).join('/');
};

// 另存为：old 位置解析出的绝对路径 → 相对新位置；无法解析（旧位置未知）的关联保持原样。
// 无任何变化时返回原数组
export const rebaseModelLinks = (links, oldProjectPath, newProjectPath) => {
  if (!Array.isArray(links)) return links;
  let changed = false;
  const next = links.map((link) => {
    if (link == null || typeof link !== 'object') return link;
    const absolute = resolveLinkPath(oldProjectPath, link.path);
    if (absolute == null) return link;
    const path = relativeLinkPath(newProjectPath, absolute);
    if (path === link.path) return link;
    changed = true;
    return {...link, path};
  });
  return changed ? next : links;
};

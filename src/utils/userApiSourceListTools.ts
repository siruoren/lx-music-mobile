/** 在线自定义源列表的纯函数工具：列表解析、脚本内容识别，不依赖 RN 运行时（可在 node 测试中直接验证） */

/** 从自定义源脚本的文件头注释块里取一个 @字段 */
export const readScriptInfo = (script: string, key: string): string => {
  const block = /^\/\*[\s\S]+?\*\//.exec(String(script).replace(/^\uFEFF/, ''))
  if (!block) return ''
  const rxp = new RegExp(`^\\s*\\*\\s?@${key}\\s+(.+)$`, 'm')
  const match = rxp.exec(block[0])
  return match ? match[1].trim() : ''
}

/** 普通 JS 原样返回；若内容是 Base64 文本，则解码为带脚本头的 JS */
export const decodeScriptContent = (content: string): string => {
  const script = String(content)
  const hasScriptHeader = (text: string) => /^\/\*[\s\S]+?\*\//.test(text.replace(/^\uFEFF/, ''))
  if (hasScriptHeader(script)) return script

  const encoded = script.replace(/^\uFEFF/, '').replace(/\s/g, '')
  if (!encoded || encoded.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return script

  const decoded = Buffer.from(encoded, 'base64').toString('utf8')
  if (!hasScriptHeader(decoded)) return script
  return decoded
}

/** 解析列表文件：每行一个地址，忽略空行与 # / // 注释行，按行去重 */
export const parseSourceList = (text: string): string[] => {
  const urls: string[] = []
  const seen = new Set<string>()
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('//') || seen.has(line)) continue
    seen.add(line)
    urls.push(line)
  }
  return urls
}

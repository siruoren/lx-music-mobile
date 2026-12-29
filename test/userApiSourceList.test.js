/**
 * 在线自定义源列表纯函数回归测试（node 直接运行：node test/userApiSourceList.test.js）
 * 被测模块：src/utils/userApiSourceListTools.ts
 */
'use strict'

global.Buffer = require('node:buffer').Buffer

const path = require('path')
const register = require('@babel/register').default
register({
  presets: [
    ['@babel/preset-env', { targets: { node: 'current' } }],
    ['@babel/preset-typescript', { onlyRemoveTypeImports: false }],
  ],
  extensions: ['.js', '.ts'],
  cwd: path.resolve(__dirname, '..'),
})

const { readScriptInfo, decodeScriptContent, parseSourceList } = require('../src/utils/userApiSourceListTools.ts')

let failed = 0
/** 断言：失败计入 failed 并打印明细，最终以退出码区分结果 */
const assert = (desc, cond) => {
  if (cond) {
    console.log('PASS:', desc)
  } else {
    failed++
    console.log('FAIL:', desc)
  }
}

const script = [
  '/*',
  ' * @name 测试音源',
  ' * @version 1.2.3',
  ' */',
  'module.exports = {}',
].join('\n')

// 列表解析
assert('列表解析：正常行', JSON.stringify(parseSourceList('http://a.js\nhttp://b.js\n')) === JSON.stringify(['http://a.js', 'http://b.js']))
assert('列表解析：忽略注释/空行并按行去重', JSON.stringify(parseSourceList('# c\n// d\nhttp://a.js\n\n  http://a.js  \nhttp://b.js')) === JSON.stringify(['http://a.js', 'http://b.js']))
assert('列表解析：剔除 BOM', parseSourceList('\uFEFFhttp://a.js').length === 1)
assert('列表解析：CRLF 换行', JSON.stringify(parseSourceList('http://a.js\r\nhttp://b.js')) === JSON.stringify(['http://a.js', 'http://b.js']))

// 脚本头信息
assert('脚本头：@name', readScriptInfo(script, 'name') === '测试音源')
assert('脚本头：@version', readScriptInfo(script, 'version') === '1.2.3')
assert('脚本头：无对应字段返回空串', readScriptInfo(script, 'description') === '')
assert('脚本头：无注释块返回空串', readScriptInfo('module.exports = {}', 'name') === '')

// Base64 音源脚本（在线列表常见发布形式）：整文件为 Base64 文本
const b64 = global.Buffer.from(script, 'utf8').toString('base64')
const decoded = decodeScriptContent(b64)
assert('Base64 解码后含脚本头', /^\/\*[\s\S]+?\*\//.test(decoded))
assert('Base64 解码还原 @name', readScriptInfo(decoded, 'name') === '测试音源')
assert('Base64 解码还原 @version', readScriptInfo(decoded, 'version') === '1.2.3')

// 不应误伤的情况
assert('普通 JS 原样返回', decodeScriptContent(script) === script)
assert('非 Base64 文本原样返回', decodeScriptContent('this is not base64!!! 123 ###') === 'this is not base64!!! 123 ###')
const noHeaderB64 = global.Buffer.from('console.log(1)', 'utf8').toString('base64')
assert('Base64 解码后无脚本头则原样返回', decodeScriptContent(noHeaderB64) === noHeaderB64)
assert('空串原样返回', decodeScriptContent('') === '')

if (failed) {
  console.error(`\nFAILED: ${failed}`)
  process.exit(1)
}
console.log('\nALL PASS')

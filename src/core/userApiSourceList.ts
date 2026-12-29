import BackgroundTimer from 'react-native-background-timer'
import { stringMd5 } from 'react-native-quick-md5'

import { state } from '@/store/userApi'
import settingState from '@/store/setting/state'
import { importUserApi, removeUserApi, log } from './userApi'
import { setApiSource } from './apiSource'
import { httpFetch } from '@/utils/request'
import { getUserApiOnlineListSources, saveUserApiOnlineListSources } from '@/utils/data'
import { decodeScriptContent, parseSourceList, readScriptInfo } from '@/utils/userApiSourceListTools'

/** 启动自动更新的延迟：等应用自身的初始化（含自定义源列表载入）跑完，避免相互覆盖 */
const STARTUP_DELAY = 2000

/** 是否有更新任务正在进行中 */
let running = false

const fetchText = async(url: string): Promise<string> => {
  const resp = await httpFetch(url).promise as { statusCode: number, body: string }
  if (resp.statusCode !== 200) throw new Error(`HTTP ${resp.statusCode}`)
  return resp.body
}

/**
 * 导入 / 更新列表文件里的全部远程自定义源。
 * 匹配规则：按「源名称」（脚本头 @name 与本地列表条目名一致）比对 ——
 *   - 本地已存在同名源 → 覆盖更新（先删本地同名旧条目再导入；若原来处于勾选状态，勾选自动切到新条目）；
 *   - 本地不存在 → 新增导入；
 *   - 脚本内容与上次一致（hash 相同且本地同名条目就是上次导入的那个）→ 跳过不动。
 * @param reason 调用来源（用于结果文案）
 * @param listUrl 远程列表文件地址
 * @returns 本次更新的结果摘要
 */
export const updateUserApiSourceList = async(reason: 'auto' | 'manual', listUrl: string): Promise<string> => {
  if (!listUrl) throw new Error(global.i18n.t('user_api_import_online_list_input_tip'))
  if (running) throw new Error(global.i18n.t('user_api_import_online_list_running_tip'))

  running = true
  try {
    const listText = await fetchText(listUrl)
    const urls = parseSourceList(listText)
    if (!urls.length) throw new Error(global.i18n.t('user_api_import_online_list_empty_tip', { url: listUrl }))

    const prevSources = await getUserApiOnlineListSources()
    const prevMap = new Map(prevSources.map(item => [item.url, item]))
    // 本地自定义源按名称建索引：同名即视为同一个源（无论是否本功能导入）
    const nameMap = new Map<string, { id: string, name: string }>()
    for (const local of state.list) {
      if (local.id && local.name && !nameMap.has(local.name)) nameMap.set(local.name, { id: local.id, name: local.name })
    }
    // 列表里多个地址指向同一份脚本时，只在第一次真正导入，其余复用其 apiId
    const importedByHash = new Map<string, string>()
    const now = Date.now()
    const lines: string[] = []
    const next: LX.UserApi.OnlineSourceInfo[] = []
    let updated = 0
    let added = 0
    let kept = 0
    let reused = 0
    let failed = 0

    const listSameNameIds = (name: string, excludeId?: string): string[] => {
      const ids: string[] = []
      for (const item of state.list) {
        if (item.id && item.name === name && item.id !== excludeId) ids.push(item.id)
      }
      return ids
    }

    for (const url of urls) {
      const prev = prevMap.get(url)
      try {
        const script = decodeScriptContent(await fetchText(url))
        if (!script.trim()) throw new Error('empty script')
        if (!/^\/\*[\s\S]+?\*\//.test(script.replace(/^\uFEFF/, ''))) {
          throw new Error(global.i18n.t('user_api_add_failed_tip'))
        }
        const hash = stringMd5(script)
        const scriptName = readScriptInfo(script, 'name') || prev?.name
        const name = scriptName ?? url
        const version = readScriptInfo(script, 'version')
        const local = nameMap.get(name)

        // 本轮内另一地址已导入过完全相同的脚本：直接复用，并清理同名的其他重复条目
        if (importedByHash.has(hash)) {
          const apiId = importedByHash.get(hash)!
          const dupIds = listSameNameIds(name, apiId)
          if (dupIds.length) await removeUserApi(dupIds).catch(err => { log.warn(`清理同名重复源失败（${name}）：`, err) })
          reused++
          next.push({ url, apiId, name, version, hash, updatedAt: now })
          nameMap.set(name, { id: apiId, name })
          lines.push(`· ${name}${version ? ` v${version}` : ''}（${global.i18n.t('user_api_import_online_list_line_reuse')}）`)
          continue
        }

        // 内容与上次一致、且本地同名条目就是上次导入的那个 → 跳过不动（id 与勾选状态原样保留）
        if (local && prev && prev.apiId === local.id && prev.hash === hash) {
          kept++
          importedByHash.set(hash, prev.apiId)
          const dupIds = listSameNameIds(name, prev.apiId)
          if (dupIds.length) {
            const activeOnDup = dupIds.includes(settingState.setting['common.apiSource'])
            await removeUserApi(dupIds).catch(err => { log.warn(`清理同名重复源失败（${name}）：`, err) })
            if (activeOnDup) setApiSource(prev.apiId)
          }
          next.push(prev)
          lines.push(`· ${name}${version ? ` v${version}` : ''}（${global.i18n.t('user_api_import_online_list_line_kept')}）`)
          continue
        }

        if (local) {
          // 本地已存在同名源 → 覆盖更新：删掉全部同名旧条目后重新导入；
          // 若其中正好是被勾选的那个，导入后把勾选切到新条目
          const idsToRemove = listSameNameIds(name)
          const wasActive = idsToRemove.includes(settingState.setting['common.apiSource'])
          if (idsToRemove.length) await removeUserApi(idsToRemove).catch(err => { log.warn(`移除本地已有源失败（${name}）：`, err) })
          const apiInfo = await importUserApi(script)
          if (wasActive) setApiSource(apiInfo.id)
          updated++
          importedByHash.set(hash, apiInfo.id)
          next.push({ url, apiId: apiInfo.id, name, version, hash, updatedAt: now })
          nameMap.set(name, { id: apiInfo.id, name })
          lines.push(`· ${name}${version ? ` v${version}` : ''}（${global.i18n.t('user_api_import_online_list_line_updated')}）`)
        } else {
          // 本地不存在 → 新增导入
          const apiInfo = await importUserApi(script)
          added++
          importedByHash.set(hash, apiInfo.id)
          next.push({ url, apiId: apiInfo.id, name, version, hash, updatedAt: now })
          nameMap.set(name, { id: apiInfo.id, name })
          lines.push(`· ${name}${version ? ` v${version}` : ''}（${global.i18n.t('user_api_import_online_list_line_added')}）`)
        }
      } catch (err: any) {
        failed++
        if (prev) next.push(prev)
        lines.push(`· ${url} —— ${err.message}`)
      }
    }

    // 列表里已去掉、但之前导入过的源：保留账本，不自动删除
    for (const item of prevSources) {
      if (!urls.includes(item.url)) next.push(item)
    }

    await saveUserApiOnlineListSources(next)

    const summary = global.i18n.t('user_api_import_online_list_result', {
      reason: global.i18n.t(reason === 'auto' ? 'user_api_import_online_list_reason_auto' : 'user_api_import_online_list_reason_manual'),
      updated,
      added,
      kept,
      reused,
      failed,
      lines: lines.join('\n'),
    })
    log.info(summary)
    return summary
  } finally {
    // eslint-disable-next-line require-atomic-updates
    running = false
  }
}

/**
 * 启动自动更新：勾选了自动更新且填写了列表地址时，延迟拉取列表并更新已导入的源。
 * 失败只写日志，不打扰用户；手动更新入口会展示结果。
 */
export const initUserApiSourceListAutoUpdate = (setting: LX.AppSetting) => {
  if (!setting['common.userApiOnlineListAutoUpdate']) return
  const listUrl = setting['common.userApiOnlineListUrl']
  if (!listUrl) return
  BackgroundTimer.setTimeout(() => {
    updateUserApiSourceList('auto', listUrl).catch(err => {
      log.error('自动更新在线自定义源列表失败：', err.message)
    })
  }, STARTUP_DELAY)
}

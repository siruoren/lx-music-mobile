import { useRef, useImperativeHandle, forwardRef, useState } from 'react'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { View } from 'react-native'
import Input from '@/components/common/Input'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { updateUserApiSourceList } from '@/core/userApiSourceList'


export interface ScriptImportOnlineListType {
  show: () => void
}


export default forwardRef<ScriptImportOnlineListType, {}>((props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const alertRef = useRef<ConfirmAlertType>(null)
  const [visible, setVisible] = useState(false)
  const [url, setUrl] = useState('')
  const [autoUpdate, setAutoUpdate] = useState(settingState.setting['common.userApiOnlineListAutoUpdate'])
  const [btn, setBtn] = useState({ disabled: false, text: t('user_api_import_online_list_update_now') })

  const handleShow = () => {
    setUrl(settingState.setting['common.userApiOnlineListUrl'])
    setAutoUpdate(settingState.setting['common.userApiOnlineListAutoUpdate'])
    setBtn({ disabled: false, text: t('user_api_import_online_list_update_now') })
    alertRef.current?.setVisible(true)
  }
  useImperativeHandle(ref, () => ({
    show() {
      if (visible) handleShow()
      else {
        setVisible(true)
        requestAnimationFrame(() => {
          handleShow()
        })
      }
    },
  }))

  const handleAutoUpdateChange = (check: boolean) => {
    setAutoUpdate(check)
    updateSetting({ 'common.userApiOnlineListAutoUpdate': check })
  }

  const handleUpdate = async() => {
    let listUrl = url.trim()
    if (!/^https?:\/\//.test(listUrl)) {
      setUrl('')
      return
    }
    setBtn({ disabled: true, text: t('user_api_import_online_list_loading') })
    updateSetting({
      'common.userApiOnlineListUrl': listUrl,
      'common.userApiOnlineListAutoUpdate': autoUpdate,
    })
    try {
      const summary = await updateUserApiSourceList('manual', listUrl)
      toast(summary, 'long')
      alertRef.current?.setVisible(false)
    } catch (err: any) {
      toast(t('user_api_import_failed_tip', { message: err.message }), 'long')
    } finally {
      setBtn({ disabled: false, text: t('user_api_import_online_list_update_now') })
    }
  }

  return (
    visible
      ? <ConfirmAlert
          ref={alertRef}
          onConfirm={handleUpdate}
          disabledConfirm={btn.disabled}
          confirmText={btn.text}
        >
          <View style={styles.content}>
            <Text style={styles.title}>{ t('user_api_btn_import_online_list')}</Text>
            <Input
              value={url}
              onChangeText={setUrl}
              placeholder={t('user_api_import_online_list_input_tip')}
              style={{ ...styles.input, backgroundColor: theme['c-primary-input-background'] }}
            />
            <View style={styles.checkboxContent}>
              <CheckBox
                check={autoUpdate}
                label={t('user_api_import_online_list_auto_update')}
                size={0.85}
                onChange={handleAutoUpdateChange}
              />
            </View>
          </View>
        </ConfirmAlert>
      : null
  )
})


const styles = createStyle({
  content: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
  title: {
    marginBottom: 5,
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 290,
    borderRadius: 4,
  },
  checkboxContent: {
    marginTop: 10,
    flexDirection: 'row',
  },
})

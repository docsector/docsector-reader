import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { versions } from 'virtual:docsector-books'
import { describe as describePageStatus, latest as latestReleased } from '../components/page-version-status.js'

export default function useHeadingStatus (props) {
  const { t } = useI18n()
  const released = latestReleased(versions)

  return computed(() => {
    if (!props.version && !props.updated && !props.status) {
      return null
    }

    const updated = typeof props.updated === 'string'
      ? props.updated.split(/[\s,]+/).filter(Boolean)
      : props.updated

    const chip = describePageStatus({
      status: props.status,
      pageVersion: props.version,
      pageUpdated: updated
    }, released)

    return chip === null
      ? null
      : { ...chip, label: t(chip.label), tooltip: t(chip.tooltip, { version: chip.version }) }
  })
}

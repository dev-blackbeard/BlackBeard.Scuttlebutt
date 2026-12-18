// A true or false kept on this device (local storage), for panels that remember being open or shut.
// Storage can be missing or refused (private windows); then it just forgets.
import { useCallback, useState } from 'react'
import { CONFIG } from '../../shared/config'

export function usePersistedFlag(name: string, fallback: boolean): [boolean, (next: boolean) => void] {
  const key = CONFIG.layout.storagePrefix + name
  const [value, setValue] = useState<boolean>(() => {
    try {
      const v = window.localStorage.getItem(key)
      return v === null ? fallback : v === '1'
    } catch {
      return fallback
    }
  })
  const set = useCallback(
    (next: boolean) => {
      setValue(next)
      try {
        window.localStorage.setItem(key, next ? '1' : '0')
      } catch {
        /* forgotten */
      }
    },
    [key],
  )
  return [value, set]
}

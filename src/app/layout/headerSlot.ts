// The top bar belongs to the app; a project screen puts its own part (back link, name, saved state)
// into the bar through this slot, so there is one bar and not two.
import { createContext, useContext } from 'react'

export const HeaderSlot = createContext<HTMLElement | null>(null)
export const useHeaderSlot = () => useContext(HeaderSlot)
